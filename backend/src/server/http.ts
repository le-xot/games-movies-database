import { Elysia } from 'elysia'
import { errorBody } from '@backend/gateway/errors'
import {
  WS_IDLE_TIMEOUT_SECONDS,
  WS_MAX_PAYLOAD_BYTES,
  wsRoutes,
  type WsRegistry,
} from '@backend/gateway/ws'
import {
  createMetricsCollector,
  METRICS_PATH,
  normalizeRouteLabel,
  PROMETHEUS_CONTENT_TYPE,
  type MetricsCollector,
} from '@backend/server/metrics'
import { isOriginAllowed } from '@backend/utils/cors-origins'
import { buildSecurityHeaders } from '@backend/utils/security-headers'
import {
  formatTraceparent,
  parseTraceparent,
  runWithTraceContext,
  type ActiveSpan,
  type Tracer,
} from '@backend/utils/tracing'
import type { Gateway } from '@backend/gateway'

export interface HttpOptions {
  corsOrigins: string[]
  production?: boolean
  /** Реестр активных WebSocket-подключений для корректного закрытия при drain. */
  wsRegistry?: WsRegistry | undefined
  /** Реестр Prometheus-метрик (отдаётся по внутреннему `GET /metrics`). */
  metrics?: MetricsCollector | undefined
  /** Опциональный OpenTelemetry-трейсер (активен только при заданном OTLP endpoint). */
  tracer?: Tracer | undefined
}

const PREFLIGHT_MAX_AGE_SECONDS = 600

/** Префикс API: под ним текстовые 404 недопустимы — контракт обещает `ApiErrorDto`. */
const API_PREFIX = '/api'

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/**
 * Серверные вебхуки с собственной аутентификацией по shared-secret заголовку
 * (cookie сессии не используют и могут приходить без Origin).
 */
const CSRF_EXEMPT_PATHS = new Set(['/api/telegram/webhook', '/api/twir/suggestion'])

/** Точные маршруты API, принимающие `multipart/form-data` (только `POST`). */
const AVATAR_UPLOAD_PATH = '/api/auth/me/avatar'
const MULTIPART_ALLOWED_PATHS = new Set([AVATAR_UPLOAD_PATH])

/** Параметризованные маршруты API, принимающие `multipart/form-data` (только `POST`). */
const PRINT_COVER_UPLOAD_PATTERN = /^\/api\/prints\/[a-zA-Z0-9_-]{1,64}\/covers$/
const PRINT_FILE_UPLOAD_PATTERN = /^\/api\/prints\/[a-zA-Z0-9_-]{1,64}\/files$/

const MULTIPART_ALLOWED_PATTERNS: readonly RegExp[] = [
  PRINT_COVER_UPLOAD_PATTERN,
  PRINT_FILE_UPLOAD_PATTERN,
]

/** Лимиты тела запроса по маршрутам (применяются ко всем мутациям `/api/*`, включая вебхуки). */
const MAX_STANDARD_BODY_BYTES = 8 * 1024 * 1024
const MAX_AVATAR_BODY_BYTES = 6 * 1024 * 1024
const MAX_PRINT_COVER_BODY_BYTES = 16 * 1024 * 1024
const MAX_PRINT_FILE_BODY_BYTES = 52 * 1024 * 1024

function isMultipartUploadAllowed(method: string, pathname: string): boolean {
  if (method !== 'POST') return false
  return (
    MULTIPART_ALLOWED_PATHS.has(pathname) ||
    MULTIPART_ALLOWED_PATTERNS.some((pattern) => pattern.test(pathname))
  )
}

function getMaxBodyBytes(method: string, pathname: string): number {
  if (method === 'POST') {
    if (pathname === AVATAR_UPLOAD_PATH) return MAX_AVATAR_BODY_BYTES
    if (PRINT_COVER_UPLOAD_PATTERN.test(pathname)) return MAX_PRINT_COVER_BODY_BYTES
    if (PRINT_FILE_UPLOAD_PATTERN.test(pathname)) return MAX_PRINT_FILE_BODY_BYTES
  }
  return MAX_STANDARD_BODY_BYTES
}

/**
 * Ограничение размера тела на всех мутирующих `/api/*` (включая `CSRF_EXEMPT_PATHS`):
 * не даём буферизовать до `maxRequestBodySize` (55 МиБ) на обычных роутах,
 * вебхуках, `/avatar` и `/covers`, а также режем chunked без `Content-Length`.
 */
function checkBodySize(request: Request, security: Record<string, string>): Response | undefined {
  const method = request.method.toUpperCase()
  if (!MUTATING_METHODS.has(method)) return undefined

  let pathname: string
  try {
    pathname = new URL(request.url).pathname
  } catch {
    return undefined
  }

  if (!isApiPath(pathname)) return undefined

  const maxBytes = getMaxBodyBytes(method, pathname)
  const rawContentLength = request.headers.get('content-length')
  if (rawContentLength !== null) {
    const trimmed = rawContentLength.trim()
    if (!/^\d+$/.test(trimmed)) {
      return new Response(JSON.stringify(errorBody(400, 'Invalid Content-Length')), {
        status: 400,
        headers: { ...security, 'content-type': 'application/json; charset=utf-8' },
      })
    }
    const contentLength = Number.parseInt(trimmed, 10)
    if (contentLength > maxBytes) {
      return new Response(JSON.stringify(errorBody(413, 'Payload Too Large')), {
        status: 413,
        headers: { ...security, 'content-type': 'application/json; charset=utf-8' },
      })
    }
  } else if (request.headers.get('transfer-encoding') !== null) {
    return new Response(JSON.stringify(errorBody(411, 'Length Required')), {
      status: 411,
      headers: { ...security, 'content-type': 'application/json; charset=utf-8' },
    })
  }

  return undefined
}

function isApiPath(pathname: string): boolean {
  return pathname === API_PREFIX || pathname.startsWith(`${API_PREFIX}/`)
}

function isOriginInList(origin: string, allowed: string[]): boolean {
  return origin.length > 0 && allowed.includes(origin)
}

function parseOrigin(url: string): string | null {
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

/**
 * Защита от CSRF на мутирующих `/api/*`-запросах:
 * 1. Проверяем `Origin` (или `Sec-Fetch-Site` / `Referer`, если `Origin` отсутствует)
 *    по списку доверенных `corsOrigins`.
 * 2. Блокируем простые form-контенты (`application/x-www-form-urlencoded`, `text/plain`,
 *    и `multipart/form-data` вне `/api/auth/me/avatar`), чтобы HTML-формы не обходили preflight.
 */
function checkCsrf(
  request: Request,
  corsOrigins: string[],
  security: Record<string, string>,
): Response | undefined {
  const method = request.method.toUpperCase()
  if (!MUTATING_METHODS.has(method)) return undefined

  let pathname: string
  try {
    pathname = new URL(request.url).pathname
  } catch {
    return undefined
  }

  if (!isApiPath(pathname) || CSRF_EXEMPT_PATHS.has(pathname)) return undefined

  const origin = request.headers.get('origin')
  if (origin !== null) {
    if (!isOriginInList(origin, corsOrigins)) {
      return new Response(JSON.stringify(errorBody(403, 'Forbidden')), {
        status: 403,
        headers: { ...security, 'content-type': 'application/json; charset=utf-8' },
      })
    }
  } else {
    const secFetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase()
    if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
      return new Response(JSON.stringify(errorBody(403, 'Forbidden')), {
        status: 403,
        headers: { ...security, 'content-type': 'application/json; charset=utf-8' },
      })
    }

    const referer = request.headers.get('referer')
    if (referer !== null) {
      const refererOrigin = parseOrigin(referer)
      if (!refererOrigin || !isOriginInList(refererOrigin, corsOrigins)) {
        return new Response(JSON.stringify(errorBody(403, 'Forbidden')), {
          status: 403,
          headers: { ...security, 'content-type': 'application/json; charset=utf-8' },
        })
      }
    }
  }

  const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
  const multipartAllowed = isMultipartUploadAllowed(method, pathname)
  if (
    contentType === 'application/x-www-form-urlencoded' ||
    contentType === 'text/plain' ||
    (contentType === 'multipart/form-data' && !multipartAllowed)
  ) {
    return new Response(JSON.stringify(errorBody(415, 'Unsupported Media Type')), {
      status: 415,
      headers: { ...security, 'content-type': 'application/json; charset=utf-8' },
    })
  }

  return undefined
}

function resolveStatusCode(status: unknown, response: unknown): number {
  if (response instanceof Response) return response.status
  if (typeof status === 'number') return status
  return 200
}

function shouldTrackMetrics(request: Request): boolean {
  if (request.method === 'OPTIONS') return false
  if (request.headers.get('upgrade')?.toLowerCase() === 'websocket') return false
  try {
    return new URL(request.url).pathname !== METRICS_PATH
  } catch {
    return true
  }
}

/**
 * HTTP-обвязка вокруг гейтвея: префикс `/api`, WebSocket `/ws`, внутренний
 * `/metrics`, заголовки безопасности и CORS.
 *
 * Статика фронта и SEO-оболочка живут в отдельном контейнере (`frontend/server/`).
 */
export function createHttpServer(gateway: Gateway, options: HttpOptions) {
  const { corsOrigins, production = false, wsRegistry, tracer } = options
  const metrics =
    options.metrics ?? createMetricsCollector({ wsConnections: () => wsRegistry?.size() ?? 0 })
  const security = buildSecurityHeaders(production)
  const requestStartNs = new WeakMap<Request, number>()
  const requestSpans = new WeakMap<Request, ActiveSpan>()

  function finishRequest(
    request: Request,
    route: string | undefined,
    status: unknown,
    res: unknown,
  ) {
    const startedAt = requestStartNs.get(request)
    if (startedAt === undefined) return
    requestStartNs.delete(request)

    const statusCode = resolveStatusCode(status, res)
    metrics.onRequestEnd({
      method: request.method,
      route: route ?? '',
      status: statusCode,
      durationSeconds: (Bun.nanoseconds() - startedAt) / 1e9,
    })

    const span = requestSpans.get(request)
    if (span) {
      requestSpans.delete(request)
      const method = request.method.toUpperCase()
      const normalizedRoute = normalizeRouteLabel(route)
      span.end({
        name: `${method} ${normalizedRoute}`,
        attributes: {
          'http.route': normalizedRoute,
          'http.response.status_code': statusCode,
        },
        ...(statusCode >= 500 ? { errorMessage: `HTTP ${statusCode}` } : {}),
      })
    }
  }

  const app = new Elysia({
    websocket: {
      maxPayloadLength: WS_MAX_PAYLOAD_BYTES,
      idleTimeout: WS_IDLE_TIMEOUT_SECONDS,
    },
  })

  if (tracer?.isEnabled()) {
    app.wrap((fn) => (...args: unknown[]) => {
      const request = args[0]
      if (!(request instanceof Request) || !shouldTrackMetrics(request)) {
        return runWithTraceContext(undefined, () => fn(...args))
      }

      const url = new URL(request.url)
      const span = tracer.startSpan({
        name: `${request.method.toUpperCase()} ${url.pathname}`,
        kind: 'SERVER',
        parent: parseTraceparent(request.headers.get('traceparent')),
        attributes: {
          'http.request.method': request.method.toUpperCase(),
          'url.path': url.pathname,
        },
      })
      requestSpans.set(request, span)
      return runWithTraceContext(span.context, () => fn(...args))
    })
  }

  return (
    app
      .onRequest((ctx) => {
        // В Bun 1.4.5+ `request.params` — экземпляр `RequestParams` с `configurable: false`.
        // Elysia 1.4.32 не клонирует не-plain объекты в `prepareDefaultInput` и падает с
        // TypeError на `Object.defineProperty` при валидации `params` каждого `:param`-роута.
        const mutableCtx = ctx as unknown as { params?: Record<string, string> }
        if (mutableCtx.params && Object.getPrototypeOf(mutableCtx.params) !== Object.prototype) {
          mutableCtx.params = { ...mutableCtx.params }
        }

        const { request, set } = ctx
        set.headers = { ...security }

        if (shouldTrackMetrics(request)) {
          requestStartNs.set(request, Bun.nanoseconds())
          metrics.onRequestStart()

          const span = requestSpans.get(request)
          if (span) {
            set.headers['traceparent'] = formatTraceparent(span.context)
          }
        }

        const origin = request.headers.get('origin') ?? undefined
        if (origin && isOriginAllowed(origin, corsOrigins)) {
          set.headers['access-control-allow-origin'] = origin
          set.headers['access-control-allow-credentials'] = 'true'
          set.headers['vary'] = 'Origin'
        }

        const bodySizeRejection = checkBodySize(request, security)
        if (bodySizeRejection) {
          finishRequest(request, undefined, bodySizeRejection.status, bodySizeRejection)
          return bodySizeRejection
        }

        const csrfRejection = checkCsrf(request, corsOrigins, security)
        if (csrfRejection) {
          finishRequest(request, undefined, csrfRejection.status, csrfRejection)
          return csrfRejection
        }

        return undefined
      })
      .onAfterResponse({ as: 'global' }, ({ request, route, set, responseValue }) => {
        finishRequest(request, route, set.status, responseValue)
      })
      .get(METRICS_PATH, () => {
        return new Response(metrics.render(), {
          headers: {
            'content-type': PROMETHEUS_CONTENT_TYPE,
            'cache-control': 'no-store',
          },
        })
      })
      .options('*', ({ request, set }) => {
        const origin = request.headers.get('origin') ?? undefined
        if (origin && isOriginAllowed(origin, corsOrigins)) {
          set.headers['access-control-allow-origin'] = origin
          set.headers['access-control-allow-credentials'] = 'true'
          set.headers['access-control-allow-methods'] = 'GET,POST,PUT,PATCH,DELETE,OPTIONS'
          set.headers['access-control-allow-headers'] =
            request.headers.get('access-control-request-headers') ?? 'content-type'
          set.headers['access-control-max-age'] = String(PREFLIGHT_MAX_AGE_SECONDS)
        }

        set.status = 204
        return null
      })
      .use(wsRoutes({ corsOrigins, registry: wsRegistry }))
      .use(new Elysia({ prefix: '/api' }).use(gateway))
      // Неизвестный метод/путь под `/api` не должен отдавать plain-text:
      // контракт обещает `ApiErrorDto`.
      .onError(({ code, request, set }) => {
        if (code !== 'NOT_FOUND') return undefined
        if (!isApiPath(new URL(request.url).pathname)) return undefined

        set.status = 404
        set.headers['content-type'] = 'application/json; charset=utf-8'

        return errorBody(404, 'Not Found')
      })
  )
}

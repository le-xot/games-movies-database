import { Elysia } from 'elysia'
import { errorBody } from '@backend/gateway/errors'
import { wsRoutes, type WsRegistry } from '@backend/gateway/ws'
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

function isApiPath(pathname: string): boolean {
  return pathname === API_PREFIX || pathname.startsWith(`${API_PREFIX}/`)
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

  const app = new Elysia()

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
        if (!origin || !isOriginAllowed(origin, corsOrigins)) return

        set.headers['access-control-allow-origin'] = origin
        set.headers['access-control-allow-credentials'] = 'true'
        set.headers['vary'] = 'Origin'
      })
      .onAfterResponse({ as: 'global' }, ({ request, route, set, response }) => {
        finishRequest(request, route, set.status, response)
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

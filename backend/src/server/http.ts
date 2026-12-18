import { Elysia } from 'elysia'
import { errorBody } from '@backend/gateway/errors'
import { wsRoutes, type WsRegistry } from '@backend/gateway/ws'
import { isOriginAllowed } from '@backend/utils/cors-origins'
import { buildSecurityHeaders } from '@backend/utils/security-headers'
import type { Gateway } from '@backend/gateway'

export interface HttpOptions {
  corsOrigins: string[]
  production?: boolean
  /** Реестр активных WebSocket-подключений для корректного закрытия при drain. */
  wsRegistry?: WsRegistry | undefined
}

const PREFLIGHT_MAX_AGE_SECONDS = 600

/** Префикс API: под ним текстовые 404 недопустимы — контракт обещает `ApiErrorDto`. */
const API_PREFIX = '/api'

function isApiPath(pathname: string): boolean {
  return pathname === API_PREFIX || pathname.startsWith(`${API_PREFIX}/`)
}

/**
 * HTTP-обвязка вокруг гейтвея: префикс `/api`, WebSocket `/ws`, заголовки
 * безопасности и CORS.
 *
 * Статика фронта и SEO-оболочка живут в отдельном контейнере (`frontend/server/`).
 */
export function createHttpServer(gateway: Gateway, options: HttpOptions) {
  const { corsOrigins, production = false, wsRegistry } = options
  const security = buildSecurityHeaders(production)

  return (
    new Elysia()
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

        const origin = request.headers.get('origin') ?? undefined
        if (!origin || !isOriginAllowed(origin, corsOrigins)) return

        set.headers['access-control-allow-origin'] = origin
        set.headers['access-control-allow-credentials'] = 'true'
        set.headers['vary'] = 'Origin'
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

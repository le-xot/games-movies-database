import { errorBody } from '@backend/gateway/errors'
import { wsRoutes, type WsRegistry } from '@backend/gateway/ws'
import { buildSitemap, DEFAULT_SITE_URL } from '@backend/server/page-meta'
import { createStaticHandler } from '@backend/server/static'
import { isOriginAllowed } from '@backend/utils/cors-origins'
import { buildSecurityHeaders } from '@backend/utils/security-headers'
import { Elysia } from 'elysia'
import type { Gateway } from '@backend/gateway'

export interface HttpOptions {
  corsOrigins: string[]
  production?: boolean
  /** Каталог собранного фронта. Без него статика не раздаётся (тесты, dev). */
  staticRoot?: string | undefined
  /** Публичный адрес сайта: из него собираются canonical, og и sitemap. */
  siteUrl?: string | undefined
  /** Реестр активных WebSocket-подключений для корректного закрытия при drain. */
  wsRegistry?: WsRegistry | undefined
}

const PREFLIGHT_MAX_AGE_SECONDS = 600

/** Префикс API: под ним SPA-фолбэк и текстовые 404 недопустимы. */
const API_PREFIX = '/api'

/** Маршрут Telegram Mini App: его встраивают во фрейм, остальному сайту нельзя. */
const MINI_APP_PATH_PREFIX = '/tg/'

function isApiPath(pathname: string): boolean {
  return pathname === API_PREFIX || pathname.startsWith(`${API_PREFIX}/`)
}

function isMiniAppPath(url: string): boolean {
  return new URL(url).pathname.startsWith(MINI_APP_PATH_PREFIX)
}

function apiNotFound(): Response {
  return new Response(JSON.stringify(errorBody(404, 'Not Found')), {
    status: 404,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

/**
 * HTTP-обвязка вокруг гейтвея: префикс `/api`, заголовки безопасности, CORS и
 * раздача собранного фронта.
 *
 * CORS сделан руками, а не плагином: правила должны совпадать с Nest-слоем
 * (`credentials: true`, только перечисленные origin'ы, первый хоп прокси).
 */
export function createHttpServer(gateway: Gateway, options: HttpOptions) {
  const {
    corsOrigins,
    production = false,
    staticRoot,
    siteUrl = DEFAULT_SITE_URL,
    wsRegistry,
  } = options
  const security = buildSecurityHeaders(production)
  const miniAppSecurity = buildSecurityHeaders(production, { telegramMiniApp: true })
  const sitemap = buildSitemap(siteUrl)

  const app = new Elysia()
    .onRequest((ctx) => {
      // В Bun 1.4.5 `request.params` — экземпляр `RequestParams` с `configurable: false`.
      // Elysia 1.4.32 не клонирует не-plain объекты в `prepareDefaultInput` и падает с
      // TypeError на `Object.defineProperty` при валидации `params` каждого `:param`-роута.
      const mutableCtx = ctx as unknown as { params?: Record<string, string> }
      if (mutableCtx.params && Object.getPrototypeOf(mutableCtx.params) !== Object.prototype) {
        mutableCtx.params = { ...mutableCtx.params }
      }

      const { request, set } = ctx
      set.headers = { ...(isMiniAppPath(request.url) ? miniAppSecurity : security) }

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
    // Неизвестный метод/путь под `/api` не должен уходить в статику и не должен
    // отдавать plain-text: контракт обещает `ApiErrorDto`.
    .onError(({ code, request, set }) => {
      if (code !== 'NOT_FOUND') return
      if (!isApiPath(new URL(request.url).pathname)) return

      set.status = 404
      set.headers['content-type'] = 'application/json; charset=utf-8'

      return errorBody(404, 'Not Found')
    })
    // Карта сайта: живёт рядом со статикой, но не зависит от неё — в dev
    // бэкенд тоже должен отдавать валидный XML, а не SPA-оболочку.
    .get(
      '/sitemap.xml',
      () =>
        new Response(sitemap, {
          headers: {
            'content-type': 'application/xml; charset=utf-8',
            'cache-control': 'public, max-age=3600',
          },
        }),
    )

  if (!staticRoot) return app

  const serveStatic = createStaticHandler(staticRoot, siteUrl)

  return app.get('/*', ({ request }) =>
    isApiPath(new URL(request.url).pathname) ? apiNotFound() : serveStatic(request),
  )
}

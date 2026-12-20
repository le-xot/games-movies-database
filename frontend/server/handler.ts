import { lstat, realpath } from 'node:fs/promises'
import { normalize, resolve, sep } from 'node:path'
import { isCompressiblePath, parseAcceptedEncodings } from './compression'
import { buildSitemap, DEFAULT_SITE_URL, injectPageMeta } from './page-meta'
import { buildSecurityHeaders } from './security-headers'
import { setAssetCacheHeaders } from './static-cache-headers'
import type { FrontendMetricsCollector, FrontendRequestKind } from './metrics'

const HTML_CONTENT_TYPE = 'text/html; charset=utf-8'
const INDEX_CACHE_CONTROL = 'no-cache'
const MINI_APP_PATH = '/tg/wordle'
const HEALTH_PATH = '/healthz'
const SITEMAP_PATH = '/sitemap.xml'

function isMiniAppPath(pathname: string): boolean {
  return pathname === MINI_APP_PATH || pathname === `${MINI_APP_PATH}/`
}

const CONTENT_TYPES = new Map<string, string>([
  ['html', HTML_CONTENT_TYPE],
  ['js', 'text/javascript; charset=utf-8'],
  ['css', 'text/css; charset=utf-8'],
  ['json', 'application/json; charset=utf-8'],
  ['svg', 'image/svg+xml'],
  ['png', 'image/png'],
  ['webp', 'image/webp'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['ico', 'image/x-icon'],
  ['woff2', 'font/woff2'],
  ['txt', 'text/plain; charset=utf-8'],
  ['xml', 'application/xml; charset=utf-8'],
])

export interface FrontendHandlerOptions {
  /** Каталог собранного фронта (`frontend/dist`). */
  root: string
  /** Публичный адрес сайта: из него собираются canonical, og и sitemap. */
  siteUrl?: string
  /** Включает CSP-заголовок (в проде — `true`). */
  production?: boolean
  /** Переводит `/healthz` в 503 на время graceful drain для Traefik. */
  isDraining?: () => boolean
  /** Опциональный реестр Prometheus-метрик. */
  metrics?: FrontendMetricsCollector
}

function contentTypeFor(path: string): string {
  const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase()

  return CONTENT_TYPES.get(extension) ?? 'application/octet-stream'
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function applyHeaders(target: Headers, extra: Record<string, string>): void {
  for (const [name, value] of Object.entries(extra)) {
    target.set(name, value)
  }
}

/**
 * HTTP-обработчик контейнера фронтенда:
 * - `/healthz` для healthcheck и graceful drain Traefik;
 * - `/sitemap.xml` из таблицы публичных страниц;
 * - статика из `root` с защитой от выхода за пределы каталога и `Cache-Control`;
 * - SPA-фолбэк на `index.html` с подстановкой `<head>` (`page-meta.ts`) и
 *   заголовками безопасности (включая исключение фрейма для `/tg/` Mini App).
 */
export function createFrontendHandler(options: FrontendHandlerOptions) {
  const { root, siteUrl = DEFAULT_SITE_URL, production = false, isDraining, metrics } = options
  const resolvedRoot = resolve(root)
  const rootWithSeparator = resolvedRoot + sep
  let realRootPromise: Promise<string> | null = null
  const getRealRoot = () => {
    realRootPromise ??= realpath(resolvedRoot).catch(() => resolvedRoot)
    return realRootPromise
  }

  async function isSafeRegularFile(filePath: string): Promise<boolean> {
    const stat = await lstat(filePath).catch(() => null)
    if (!stat || !stat.isFile() || stat.isSymbolicLink()) return false
    const [realRoot, realFile] = await Promise.all([
      getRealRoot(),
      realpath(filePath).catch(() => null),
    ])
    if (!realFile) return false
    return realFile.startsWith(realRoot + sep)
  }
  const indexFile = resolve(resolvedRoot, 'index.html')
  const security = buildSecurityHeaders(production)
  const miniAppSecurity = buildSecurityHeaders(production, { telegramMiniApp: true })
  const sitemap = buildSitemap(siteUrl)
  let cachedIndexHtml: string | null = null

  async function readIndexHtml(): Promise<string | null> {
    if (cachedIndexHtml !== null) return cachedIndexHtml
    const index = Bun.file(indexFile)
    if (!(await index.exists())) return null
    cachedIndexHtml = await index.text()
    return cachedIndexHtml
  }

  return async function handleFrontend(request: Request): Promise<Response> {
    const startedAt = metrics ? Bun.nanoseconds() : 0
    const record = (kind: FrontendRequestKind, response: Response): Response => {
      metrics?.recordRequest({
        kind,
        status: response.status,
        durationSeconds: (Bun.nanoseconds() - startedAt) / 1e9,
      })
      return response
    }

    let baseSecurity = security

    try {
      const url = new URL(request.url)
      const pathname = url.pathname
      const headOnly = request.method === 'HEAD'
      baseSecurity = isMiniAppPath(pathname) ? miniAppSecurity : security

      if (request.method !== 'GET' && !headOnly) {
        const headers = new Headers({ allow: 'GET, HEAD' })
        applyHeaders(headers, baseSecurity)
        return record('other', new Response('Method Not Allowed', { status: 405, headers }))
      }

      if (pathname === HEALTH_PATH) {
        const draining = isDraining?.() === true
        const headers = new Headers({
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
          'x-robots-tag': 'noindex',
        })
        applyHeaders(headers, security)

        return record(
          'health',
          new Response(headOnly ? null : JSON.stringify({ status: draining ? 'draining' : 'ok' }), {
            status: draining ? 503 : 200,
            headers,
          }),
        )
      }

      if (pathname === SITEMAP_PATH) {
        const headers = new Headers({
          'content-type': 'application/xml; charset=utf-8',
          'cache-control': 'public, max-age=3600',
        })
        applyHeaders(headers, security)

        return record('sitemap', new Response(headOnly ? null : sitemap, { status: 200, headers }))
      }

      const requested = safeDecode(pathname)
      if (pathname.includes('\0') || requested.includes('\0')) {
        const headers = new Headers({ 'content-type': 'text/plain; charset=utf-8' })
        applyHeaders(headers, baseSecurity)
        return record(
          'other',
          new Response(headOnly ? null : 'Bad Request', { status: 400, headers }),
        )
      }

      const candidate = resolve(resolvedRoot, `.${normalize(requested)}`)
      const insideRoot = candidate === resolvedRoot || candidate.startsWith(rootWithSeparator)

      const isSidecar = candidate.endsWith('.br') || candidate.endsWith('.gz')
      if (insideRoot && candidate !== resolvedRoot && candidate !== indexFile && !isSidecar) {
        if (await isSafeRegularFile(candidate)) {
          const file = Bun.file(candidate)
          const headers = new Headers({ 'content-type': contentTypeFor(candidate) })
          applyHeaders(headers, baseSecurity)
          setAssetCacheHeaders(
            { setHeader: (name, value) => headers.set(name, value) },
            candidate,
            resolvedRoot,
          )

          let bodyFile = file
          if (isCompressiblePath(candidate)) {
            headers.set('vary', 'Accept-Encoding')
            for (const encoding of parseAcceptedEncodings(request.headers.get('accept-encoding'))) {
              const ext = encoding === 'br' ? '.br' : '.gz'
              const compressedPath = `${candidate}${ext}`
              if (await isSafeRegularFile(compressedPath)) {
                bodyFile = Bun.file(compressedPath)
                headers.set('content-encoding', encoding)
                break
              }
            }
          }

          headers.set('content-length', String(bodyFile.size))
          return record(
            'static',
            new Response(headOnly ? null : bodyFile, { status: 200, headers }),
          )
        }
      }

      const indexHtml = await readIndexHtml()
      if (indexHtml === null) {
        const headers = new Headers()
        applyHeaders(headers, baseSecurity)
        return record('spa', new Response(headOnly ? null : 'Not Found', { status: 404, headers }))
      }

      const headers = new Headers({
        'content-type': HTML_CONTENT_TYPE,
        'cache-control': INDEX_CACHE_CONTROL,
      })
      applyHeaders(headers, baseSecurity)

      if (headOnly) {
        return record('spa', new Response(null, { status: 200, headers }))
      }

      return record(
        'spa',
        new Response(injectPageMeta(indexHtml, pathname, siteUrl), {
          status: 200,
          headers,
        }),
      )
    } catch {
      const headers = new Headers({ 'content-type': 'text/plain; charset=utf-8' })
      applyHeaders(headers, baseSecurity)
      return record('other', new Response('Internal Server Error', { status: 500, headers }))
    }
  }
}

import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  buildSitemap,
  getCanonicalPagePaths,
  getKnownPrivateRoutes,
  getRedirectPageEntries,
  injectPageMeta,
  isKnownClientRoute,
  normalizePath,
  resolvePageMeta,
} from '../page-meta'

const SITE = 'https://le-xot.dev'

function stripComments(source: string): string {
  return source.replace(
    /(['"`])(?:\\.|(?!\1)[\s\S])*\1|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (match, quote: string | undefined) => (quote ? match : ''),
  )
}

function findMatchingDelimiter(
  source: string,
  openIndex: number,
  open: string,
  close: string,
): number {
  let depth = 0
  let i = openIndex
  while (i < source.length) {
    const ch = source[i]
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch
      i += 1
      while (i < source.length) {
        if (source[i] === '\\') {
          i += 2
          continue
        }
        if (source[i] === quote) {
          i += 1
          break
        }
        i += 1
      }
      continue
    }
    if (ch === open) depth += 1
    else if (ch === close) {
      depth -= 1
      if (depth === 0) return i
    }
    i += 1
  }
  return -1
}

function splitTopLevelItems(body: string): string[] {
  const items: string[] = []
  let start = 0
  let brace = 0
  let bracket = 0
  let paren = 0
  let i = 0
  while (i < body.length) {
    const ch = body[i]
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch
      i += 1
      while (i < body.length) {
        if (body[i] === '\\') {
          i += 2
          continue
        }
        if (body[i] === quote) {
          i += 1
          break
        }
        i += 1
      }
      continue
    }
    if (ch === '{') brace += 1
    else if (ch === '}') brace -= 1
    else if (ch === '[') bracket += 1
    else if (ch === ']') bracket -= 1
    else if (ch === '(') paren += 1
    else if (ch === ')') paren -= 1
    else if (ch === ',' && brace === 0 && bracket === 0 && paren === 0) {
      const item = body.slice(start, i).trim()
      if (item) items.push(item)
      start = i + 1
    }
    i += 1
  }
  const tail = body.slice(start).trim()
  if (tail) items.push(tail)
  return items
}

function resolvePathExpr(expr: string, pathByKey: ReadonlyMap<string, string>): string | null {
  const trimmed = expr.trim()
  const refMatch = trimmed.match(/^ROUTER_PATHS\.(\w+)$/)
  if (refMatch?.[1]) return pathByKey.get(refMatch[1]) ?? null
  const literalMatch = trimmed.match(/^['"]([^'"]+)['"]$/)
  if (literalMatch?.[1]) return literalMatch[1]
  return null
}

function resolveRedirectExpr(expr: string, pathByKey: ReadonlyMap<string, string>): string | null {
  const direct = resolvePathExpr(expr, pathByKey)
  if (direct) return direct
  const objMatch = expr.trim().match(/^\{([\s\S]*)\}$/)
  if (!objMatch?.[1]) return null
  for (const prop of splitTopLevelItems(objMatch[1])) {
    const pathProp = prop.match(/^path\s*:\s*([\s\S]+)$/)
    if (pathProp?.[1]) return resolvePathExpr(pathProp[1], pathByKey)
  }
  return null
}

function parseRegisteredClientRoutes(routerSourceInput?: string) {
  const routerPathsSource = readFileSync(
    resolve(import.meta.dir, '../../src/router/router-paths.ts'),
    'utf8',
  )
  const routerSource = stripComments(
    routerSourceInput ??
      readFileSync(resolve(import.meta.dir, '../../src/router/router.ts'), 'utf8'),
  )
  const genreRegistrySource = stripComments(
    readFileSync(resolve(import.meta.dir, '../../src/lib/genre-registry.ts'), 'utf8'),
  )

  const pathByKey = new Map<string, string>()
  const pathsBlock =
    routerPathsSource.match(/export const ROUTER_PATHS = \{([\s\S]*?)\} as const/)?.[1] ?? ''
  for (const match of pathsBlock.matchAll(/(\w+):\s*'([^']+)'/g)) {
    if (match[1] && match[2]) pathByKey.set(match[1], match[2])
  }

  const genrePaths: string[] = []
  for (const match of genreRegistrySource.matchAll(/path:\s*ROUTER_PATHS\.(\w+)/g)) {
    const path = match[1] ? pathByKey.get(match[1]) : undefined
    if (path) genrePaths.push(path)
  }

  const routesDecl = routerSource.match(/const ROUTES(?:\s*:[^=]+)?\s*=\s*\[/)
  expect(routesDecl?.index).toBeDefined()
  const arrayOpen = (routesDecl?.index ?? 0) + (routesDecl?.[0].length ?? 0) - 1
  const arrayClose = findMatchingDelimiter(routerSource, arrayOpen, '[', ']')
  expect(arrayClose).toBeGreaterThan(arrayOpen)

  const notFoundPath = pathByKey.get('notFound')
  const staticPaths = new Set<string>()
  const paramPaths = new Set<string>()
  const redirects = new Map<string, string>()

  function visitRouteArray(arrayBody: string) {
    for (const item of splitTopLevelItems(arrayBody)) {
      if (item === '...GENRE_ROUTES') {
        for (const path of genrePaths) staticPaths.add(path)
        continue
      }
      if (!item.startsWith('{') || !item.endsWith('}')) continue

      let routePath: string | null = null
      let redirectTarget: string | null = null
      let childrenBody: string | null = null

      for (const prop of splitTopLevelItems(item.slice(1, -1))) {
        const colonIdx = prop.indexOf(':')
        if (colonIdx === -1) continue
        const key = prop.slice(0, colonIdx).trim()
        const value = prop.slice(colonIdx + 1).trim()
        if (key === 'path') {
          routePath = resolvePathExpr(value, pathByKey)
        } else if (key === 'redirect') {
          redirectTarget = resolveRedirectExpr(value, pathByKey)
        } else if (key === 'children' && value.startsWith('[') && value.endsWith(']')) {
          childrenBody = value.slice(1, -1)
        }
      }

      if (routePath && routePath !== '/_app' && routePath !== notFoundPath) {
        if (routePath.includes(':')) {
          paramPaths.add(routePath)
        } else {
          staticPaths.add(routePath)
        }
        if (redirectTarget) {
          redirects.set(routePath, redirectTarget)
        }
      }

      if (childrenBody !== null) {
        visitRouteArray(childrenBody)
      }
    }
  }

  visitRouteArray(routerSource.slice(arrayOpen + 1, arrayClose))

  const paramPatterns = [...paramPaths].map(
    (path) => new RegExp(`^${path.replaceAll(/:[a-zA-Z0-9_]+/g, '[^/]+')}$`),
  )

  return { pathByKey, staticPaths, paramPaths, paramPatterns, redirects }
}

function findPageMetaParityIssues(routerSourceInput?: string) {
  const { pathByKey, staticPaths, paramPaths, paramPatterns, redirects } =
    parseRegisteredClientRoutes(routerSourceInput)
  expect(pathByKey.size).toBeGreaterThan(0)
  expect(staticPaths.size).toBeGreaterThan(0)

  const uncovered: string[] = []
  for (const [key, path] of pathByKey) {
    if (key === 'notFound') continue
    const samplePath = path.replaceAll(/:[a-zA-Z0-9_]+/g, 'sample')
    if (!isKnownClientRoute(samplePath)) {
      uncovered.push(
        `${key} (${path}): добавь запись в frontend/server/page-meta.ts (PAGES или KNOWN_PRIVATE_ROUTES/KNOWN_PARAM_ROUTES)`,
      )
    }
    if (!staticPaths.has(path) && !paramPaths.has(path)) {
      uncovered.push(`${key} (${path}): объявлен в ROUTER_PATHS, но не зарегистрирован в router.ts`)
    }
  }

  for (const path of staticPaths) {
    if (!isKnownClientRoute(path)) {
      uncovered.push(
        `${path}: зарегистрирован в router.ts, но отсутствует в frontend/server/page-meta.ts`,
      )
    }
  }

  const staleCanonicalInPageMeta = getCanonicalPagePaths().filter(
    (path) => !staticPaths.has(path) || redirects.has(path),
  )

  const stalePrivateInPageMeta = getKnownPrivateRoutes().filter((path) => !staticPaths.has(path))

  const staleRedirectsInPageMeta = getRedirectPageEntries().filter(
    ({ path, canonicalPath }) => redirects.get(path) !== canonicalPath,
  )

  const staleParamInPageMeta = ['/db/users/sample/ratings'].filter(
    (samplePath) => !paramPatterns.some((re) => re.test(samplePath)),
  )

  return {
    uncovered,
    staleCanonicalInPageMeta,
    stalePrivateInPageMeta,
    staleRedirectsInPageMeta,
    staleParamInPageMeta,
  }
}

describe('page meta', () => {
  it('normalizes trailing slashes and queries', () => {
    expect(normalizePath('/db/games/')).toBe('/db/games')
    expect(normalizePath('/db/games?page=2')).toBe('/db/games')
    expect(normalizePath('/')).toBe('/')
    expect(normalizePath('')).toBe('/')
  })

  it('takes the title, description and canonical from the page table', () => {
    const meta = resolvePageMeta('/db/games/')

    expect(meta.title).toContain('Игры Лешота')
    expect(meta.indexable).toBe(true)
    expect(meta.canonicalPath).toBe('/db/games')
  })

  it('keeps redirect pages pointing to their canonical paths', () => {
    expect(resolvePageMeta('/db').canonicalPath).toBe('/db/suggestion')
    expect(resolvePageMeta('/db/wordle').canonicalPath).toBe('/wordle')
    expect(resolvePageMeta('/db/cocktails').canonicalPath).toBe('/bar')
    expect(resolvePageMeta('/cocktails').canonicalPath).toBe('/bar')
  })

  it('closes private pages from the index', () => {
    for (const path of [
      '/studio',
      '/studio/records',
      '/studio/suggestions',
      '/studio/users',
      '/studio/merge',
      '/studio/steam',
      '/studio/artifacts',
      '/admin',
      '/admin/users',
      '/db/admin',
      '/db/ratings/my',
      '/db/users/58511e26-c706-44be-af4e-be39302f35a9/ratings',
      '/auth/callback/twitch',
      '/auth/callback/github',
    ]) {
      expect(resolvePageMeta(path).indexable).toBe(false)
    }
  })

  it('closes unknown pages from the index and omits reflected canonical URLs', () => {
    const meta = resolvePageMeta('/nope')
    expect(meta.indexable).toBe(false)
    expect(meta.canonicalPath).toBeNull()

    const shell = '<html><head><!--seo:start--><!--seo:end--></head><body>TAIL_MARKER</body></html>'
    const injected = injectPageMeta(shell, "/unknown/$'/$`/$&", SITE)
    expect(injected).not.toContain('<link rel="canonical"')
    expect(injected).not.toContain('og:url')
    expect(injected.split('TAIL_MARKER').length).toBe(2)
  })

  it('renders the home head with structured data and keywords', () => {
    const html = injectPageMeta('<!--seo:start--><title>old</title><!--seo:end-->', '/', SITE)

    expect(html).toContain('<title>Лешот — сайт Лешота</title>')
    expect(html).toContain('<link rel="canonical" href="https://le-xot.dev/" />')
    expect(html).toContain('application/ld+json')
    expect(html).toContain('Лехот')
    expect(html).toContain('<meta name="robots" content="index,follow" />')
  })

  it('marks private pages as noindex', () => {
    const html = injectPageMeta('<!--seo:start--><!--seo:end-->', '/db/ratings/my', SITE)

    expect(html).toContain('<meta name="robots" content="noindex,follow" />')
    expect(html).not.toContain('application/ld+json')
  })

  it('leaves a shell without markers untouched', () => {
    const shell = '<!doctype html><title>app</title>'

    expect(injectPageMeta(shell, '/db/games', SITE)).toBe(shell)
  })

  it('keeps the Telegram Mini App out of the index and the sitemap', () => {
    const html = injectPageMeta('<!--seo:start--><!--seo:end-->', '/tg/wordle', SITE)

    expect(html).toContain('<meta name="robots" content="noindex,follow" />')
    expect(html).toContain('<title>Вордли Лешота — игра в слова</title>')
    expect(buildSitemap(SITE)).not.toContain('/tg/wordle')
  })

  it('lists public pages in the sitemap without redirects', () => {
    const xml = buildSitemap(SITE)

    expect(xml).toContain('<loc>https://le-xot.dev/</loc>')
    expect(xml).toContain('<loc>https://le-xot.dev/db/games</loc>')
    expect(xml).toContain('<loc>https://le-xot.dev/db/suggestion</loc>')
    expect(xml).toContain('<loc>https://le-xot.dev/prints</loc>')
    expect(xml).toContain('<loc>https://le-xot.dev/wordle</loc>')
    expect(xml).toContain('<loc>https://le-xot.dev/bar</loc>')
    expect(xml).not.toContain('<loc>https://le-xot.dev/db</loc>')
    expect(xml).not.toContain('<loc>https://le-xot.dev/db/wordle</loc>')
    expect(xml).not.toContain('<loc>https://le-xot.dev/db/cocktails</loc>')
    expect(xml).not.toContain('<loc>https://le-xot.dev/cocktails</loc>')
    expect(xml).not.toContain('/admin')
  })

  it('keeps bidirectional parity between router.ts, ROUTER_PATHS and page-meta.ts', () => {
    expect(isKnownClientRoute('/db/users/sample/ratings')).toBe(true)
    expect(findPageMetaParityIssues()).toEqual({
      uncovered: [],
      staleCanonicalInPageMeta: [],
      stalePrivateInPageMeta: [],
      staleRedirectsInPageMeta: [],
      staleParamInPageMeta: [],
    })
  })

  it('detects stale legacy redirects, private routes and param routes removed from router.ts', () => {
    const routerSource = readFileSync(
      resolve(import.meta.dir, '../../src/router/router.ts'),
      'utf8',
    )

    const withoutRedirect = routerSource.replace(
      "{ path: '/cocktails', redirect: ROUTER_PATHS.bar },",
      '',
    )
    expect(withoutRedirect).not.toBe(routerSource)
    expect(findPageMetaParityIssues(withoutRedirect).staleRedirectsInPageMeta).toContainEqual({
      path: '/cocktails',
      canonicalPath: '/bar',
    })

    const withoutPrivateRedirect = routerSource.replace(
      "{ path: '/admin/artifacts', redirect: ROUTER_PATHS.studioArtifacts },",
      '',
    )
    expect(withoutPrivateRedirect).not.toBe(routerSource)
    expect(findPageMetaParityIssues(withoutPrivateRedirect).stalePrivateInPageMeta).toContain(
      '/admin/artifacts',
    )

    const withoutParamRoute = routerSource.replace(
      'path: ROUTER_PATHS.userRatings,',
      "path: '/removed-user-ratings',",
    )
    expect(withoutParamRoute).not.toBe(routerSource)
    expect(findPageMetaParityIssues(withoutParamRoute).staleParamInPageMeta).toContain(
      '/db/users/sample/ratings',
    )
  })

  it('starts every canonical PAGES title with the formatted client title from router.ts', () => {
    const routerPathsSource = readFileSync(
      resolve(import.meta.dir, '../../src/router/router-paths.ts'),
      'utf8',
    )
    const routerSource = readFileSync(
      resolve(import.meta.dir, '../../src/router/router.ts'),
      'utf8',
    )
    const genreRegistrySource = readFileSync(
      resolve(import.meta.dir, '../../src/lib/genre-registry.ts'),
      'utf8',
    )
    const useTitleSource = readFileSync(
      resolve(import.meta.dir, '../../src/stores/use-title.ts'),
      'utf8',
    )

    const suffix = useTitleSource.match(/export const APP_TITLE_SUFFIX = '([^']+)'/)?.[1]
    expect(suffix).toBeTruthy()

    const pathByKey = new Map<string, string>()
    const pathsBlock =
      routerPathsSource.match(/export const ROUTER_PATHS = \{([\s\S]*?)\} as const/)?.[1] ?? ''
    for (const match of pathsBlock.matchAll(/(\w+):\s*'([^']+)'/g)) {
      if (match[1] && match[2]) pathByKey.set(match[1], match[2])
    }

    const clientTitles = new Map<string, string>()
    const formatClientTitle = (title: string, withSuffix: boolean) =>
      withSuffix ? `${title} ${suffix}` : title

    // Жанровые маршруты в router.ts строятся из GENRES (`meta: { title: entry.label }`).
    for (const match of genreRegistrySource.matchAll(
      /path:\s*ROUTER_PATHS\.(\w+),[\s\S]*?label:\s*'([^']+)'/g,
    )) {
      const path = match[1] ? pathByKey.get(match[1]) : undefined
      if (path && match[2]) {
        clientTitles.set(path, formatClientTitle(match[2], true))
      }
    }

    // Статические маршруты из ROUTES в router.ts.
    for (const match of routerSource.matchAll(
      /path:\s*ROUTER_PATHS\.(\w+),[\s\S]*?meta:\s*\{([^}]*)\}/g,
    )) {
      const path = match[1] ? pathByKey.get(match[1]) : undefined
      const metaBody = match[2] ?? ''
      const title = metaBody.match(/title:\s*'([^']+)'/)?.[1]
      if (!path || !title) continue
      // Для родительского `home-layout` и дочернего `home` оба используют ROUTER_PATHS.home —
      // последний (дочерний) маршрут перезаписывает заголовок родителя, как и в Vue Router.
      const withSuffix = !/titleSuffix:\s*false/.test(metaBody)
      clientTitles.set(path, formatClientTitle(title, withSuffix))
    }

    const mismatches: string[] = []
    for (const path of getCanonicalPagePaths()) {
      const expectedPrefix = clientTitles.get(path)
      const actualTitle = resolvePageMeta(path).title
      if (!expectedPrefix) {
        mismatches.push(`${path}: не найден client meta.title в router.ts`)
      } else if (!actualTitle.startsWith(expectedPrefix)) {
        mismatches.push(
          `${path}: server title "${actualTitle}" не начинается с "${expectedPrefix}"`,
        )
      }
    }

    expect(mismatches).toEqual([])
  })

  it('matches only exact known client routes and rejects unknown subpaths under private prefixes', () => {
    for (const known of [
      '/studio/users',
      '/admin/users',
      '/auth/callback/twitch',
      '/db/users/123/ratings',
    ]) {
      expect(isKnownClientRoute(known)).toBe(true)
    }

    for (const unknown of [
      '/studio/missing',
      '/admin/foo',
      '/auth/callback/unknown',
      '/db/users/123/ratings/extra',
    ]) {
      expect(isKnownClientRoute(unknown)).toBe(false)
      expect(resolvePageMeta(unknown).indexable).toBe(false)
    }
  })
})

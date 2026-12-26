import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  buildSitemap,
  getCanonicalPagePaths,
  injectPageMeta,
  isKnownClientRoute,
  normalizePath,
  resolvePageMeta,
} from '../page-meta'

const SITE = 'https://le-xot.dev'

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
    expect(xml).toContain('<loc>https://le-xot.dev/wordle</loc>')
    expect(xml).toContain('<loc>https://le-xot.dev/bar</loc>')
    expect(xml).not.toContain('<loc>https://le-xot.dev/db</loc>')
    expect(xml).not.toContain('<loc>https://le-xot.dev/db/wordle</loc>')
    expect(xml).not.toContain('<loc>https://le-xot.dev/db/cocktails</loc>')
    expect(xml).not.toContain('<loc>https://le-xot.dev/cocktails</loc>')
    expect(xml).not.toContain('/admin')
  })

  it('keeps bidirectional parity between ROUTER_PATHS and page-meta.ts', () => {
    const routerPathsFile = resolve(import.meta.dir, '../../src/router/router-paths.ts')
    const source = readFileSync(routerPathsFile, 'utf8')
    const block = source.match(/export const ROUTER_PATHS = \{([\s\S]*?)\} as const/)?.[1] ?? ''
    const routerEntries = [...block.matchAll(/(\w+):\s*'([^']+)'/g)].map((match) => ({
      key: match[1],
      path: match[2],
    }))
    expect(routerEntries.length).toBeGreaterThan(0)

    const uncovered: string[] = []
    const routerStaticPaths = new Set<string>()
    for (const { key, path } of routerEntries) {
      if (key === 'notFound') continue
      routerStaticPaths.add(path)
      const samplePath = path.replaceAll(/:[a-zA-Z0-9_]+/g, 'sample')
      if (!isKnownClientRoute(samplePath)) {
        uncovered.push(
          `${key} (${path}): добавь запись в frontend/server/page-meta.ts (PAGES или KNOWN_PRIVATE_ROUTES/KNOWN_PARAM_ROUTES)`,
        )
      }
    }

    const staleInPageMeta = getCanonicalPagePaths().filter((path) => !routerStaticPaths.has(path))

    expect({ uncovered, staleInPageMeta }).toEqual({ uncovered: [], staleInPageMeta: [] })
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

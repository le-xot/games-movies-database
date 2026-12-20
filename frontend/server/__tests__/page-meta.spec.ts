import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  buildSitemap,
  getCanonicalPagePaths,
  hasExplicitPageMeta,
  injectPageMeta,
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
    expect(html).toContain('<title>Вордли — игра в слова</title>')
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
      key: match[1]!,
      path: match[2]!,
    }))
    expect(routerEntries.length).toBeGreaterThan(0)

    const uncovered: string[] = []
    const routerStaticPaths = new Set<string>()
    for (const { key, path } of routerEntries) {
      if (key === 'notFound') continue
      routerStaticPaths.add(path)
      const samplePath = path.replaceAll(/:[a-zA-Z0-9_]+/g, 'sample')
      if (!hasExplicitPageMeta(samplePath)) {
        uncovered.push(
          `${key} (${path}): добавь запись в frontend/server/page-meta.ts (PAGES или PRIVATE_PATHS)`,
        )
      }
    }

    const staleInPageMeta = getCanonicalPagePaths().filter((path) => !routerStaticPaths.has(path))

    expect({ uncovered, staleInPageMeta }).toEqual({ uncovered: [], staleInPageMeta: [] })
  })
})

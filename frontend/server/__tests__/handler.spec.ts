import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFrontendHandler } from '../handler'

/** Как в проде: каталог собранного фронта называется dist — от него зависит логика кеша. */
let root: string

function build(overrides: { production?: boolean; isDraining?: () => boolean } = {}) {
  return createFrontendHandler({
    root,
    production: overrides.production ?? true,
    isDraining: overrides.isDraining,
  })
}

async function request(
  path: string,
  init?: RequestInit,
  overrides?: { production?: boolean; isDraining?: () => boolean },
) {
  return await build(overrides)(new Request(`http://localhost${path}`, init))
}

beforeAll(() => {
  root = join(mkdtempSync(join(tmpdir(), 'gmd-frontend-')), 'dist')
  mkdirSync(join(root, 'assets'), { recursive: true })
  mkdirSync(join(root, 'images'), { recursive: true })
  writeFileSync(
    join(root, 'index.html'),
    '<!doctype html><html><head><!--seo:start--><title>app</title><!--seo:end--></head><body>shell</body></html>',
  )
  writeFileSync(join(root, 'assets/app-abc123.js'), 'console.log("app")')
  writeFileSync(join(root, 'images/lexot.webp'), 'binary')
  writeFileSync(join(root, 'robots.txt'), 'User-agent: *\nAllow: /\n')
})

afterAll(() => {
  rmSync(join(root, '..'), { recursive: true, force: true })
})

describe('frontend static server', () => {
  it('answers /healthz with 200 when ready and 503 when draining', async () => {
    const ok = await request('/healthz')
    expect(ok.status).toBe(200)
    expect(ok.headers.get('cache-control')).toBe('no-store')
    expect(ok.headers.get('x-robots-tag')).toBe('noindex')
    expect(await ok.json()).toEqual({ status: 'ok' })

    const draining = await request('/healthz', undefined, { isDraining: () => true })
    expect(draining.status).toBe(503)
    expect(await draining.json()).toEqual({ status: 'draining' })
  })

  it('serves hashed assets as immutable', async () => {
    const response = await request('/assets/app-abc123.js')

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(await response.text()).toBe('console.log("app")')
  })

  it('serves public images with a short cache', async () => {
    const response = await request('/images/lexot.webp')

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('public, max-age=86400')
  })

  it('serves plain public files like robots.txt', async () => {
    const response = await request('/robots.txt')

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/plain')
    expect(await response.text()).toContain('Allow: /')
  })

  it('falls back to index.html with injected page meta for client-side routes', async () => {
    const response = await request('/db/games')

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(response.headers.get('cache-control')).toBe('no-cache')
    expect(response.headers.get('x-frame-options')).toBe('DENY')
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")

    const html = await response.text()
    expect(html).toContain('<title>Игры Лешота — оценки и мнения</title>')
    expect(html).toContain('<link rel="canonical" href="https://le-xot.dev/db/games" />')
    expect(html).toContain('shell')
  })

  it('lets Telegram frame the Mini App page only', async () => {
    const miniApp = await request('/tg/wordle')
    const site = await request('/wordle')

    expect(miniApp.headers.get('x-frame-options')).toBeNull()
    expect(miniApp.headers.get('content-security-policy')).toContain('https://web.telegram.org')
    expect(miniApp.headers.get('content-security-policy')).toContain('https://telegram.org')

    expect(site.headers.get('x-frame-options')).toBe('DENY')
    expect(site.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
  })

  it('closes private pages from the index', async () => {
    const response = await request('/db/users/58511e26-c706-44be-af4e-be39302f35a9/ratings')

    expect(await response.text()).toContain('<meta name="robots" content="noindex,follow" />')
  })

  it('serves sitemap.xml above the static fallback', async () => {
    const response = await request('/sitemap.xml')

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/xml')
    expect(response.headers.get('cache-control')).toBe('public, max-age=3600')

    const xml = await response.text()
    expect(xml).toContain('<loc>https://le-xot.dev/db/games</loc>')
    expect(xml).not.toContain('/db/admin')
  })

  it('does not let a request escape the static root', async () => {
    const response = await request('/%2e%2e/%2e%2e/etc/passwd')

    expect(await response.text()).toContain('shell')
  })

  it('supports HEAD requests and rejects non-read methods with 405', async () => {
    const head = await request('/db/games', { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(head.headers.get('content-type')).toContain('text/html')
    expect(await head.text()).toBe('')

    const post = await request('/db/games', { method: 'POST' })
    expect(post.status).toBe(405)
    expect(post.headers.get('allow')).toBe('GET, HEAD')
  })
})

import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliDecompressSync } from 'node:zlib'
import { parseAcceptedEncodings } from '../compression'
import { createFrontendHandler } from '../handler'
import { precompressDirectory } from '../precompress'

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

beforeAll(async () => {
  root = join(mkdtempSync(join(tmpdir(), 'gmd-frontend-')), 'dist')
  mkdirSync(join(root, 'assets'), { recursive: true })
  mkdirSync(join(root, 'images'), { recursive: true })
  writeFileSync(
    join(root, 'index.html'),
    '<!doctype html><html><head><!--seo:start--><title>app</title><!--seo:end--></head><body>shell</body></html>',
  )
  const largeBundle = 'export const items = [' + '"hello-world",'.repeat(80) + '];\n'
  writeFileSync(join(root, 'assets/app-abc123.js'), 'console.log("app")')
  writeFileSync(join(root, 'assets/bundle-xyz789.js'), largeBundle)
  writeFileSync(join(root, 'images/lexot.webp'), 'binary')
  writeFileSync(join(root, 'robots.txt'), 'User-agent: *\nAllow: /\n')
  await precompressDirectory(root)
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
    const otherTg = await request('/tg/other')
    const site = await request('/wordle')

    expect(miniApp.status).toBe(200)
    expect(miniApp.headers.get('x-frame-options')).toBeNull()
    expect(miniApp.headers.get('content-security-policy')).toContain('https://web.telegram.org')
    expect(miniApp.headers.get('content-security-policy')).toContain(
      'https://telegram.org/js/telegram-web-app.js',
    )

    expect(otherTg.status).toBe(404)
    expect(otherTg.headers.get('x-frame-options')).toBe('DENY')
    expect(otherTg.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")

    expect(site.status).toBe(200)
    expect(site.headers.get('x-frame-options')).toBe('DENY')
    expect(site.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
  })

  it('closes private pages from the index', async () => {
    const response = await request('/db/users/58511e26-c706-44be-af4e-be39302f35a9/ratings')

    expect(response.status).toBe(200)
    expect(await response.text()).toContain('<meta name="robots" content="noindex,follow" />')
  })

  it('returns 200 for known redirect routes and 404 with SPA shell for unknown URLs', async () => {
    for (const path of [
      '/db',
      '/db/wordle',
      '/cocktails',
      '/admin',
      '/studio/users',
      '/admin/users',
      '/auth/callback/twitch',
      '/db/users/123/ratings',
    ]) {
      const res = await request(path)
      expect(res.status).toBe(200)
      expect(await res.text()).toContain('shell')
    }

    for (const path of [
      '/definitely-missing',
      '/studio/missing',
      '/admin/foo',
      '/auth/callback/unknown',
    ]) {
      const unknownGet = await request(path)
      expect(unknownGet.status).toBe(404)
      expect(unknownGet.headers.get('content-type')).toContain('text/html')
      const unknownHtml = await unknownGet.text()
      expect(unknownHtml).toContain('shell')
      expect(unknownHtml).toContain('<meta name="robots" content="noindex,follow" />')
    }

    const unknownHead = await request('/definitely-missing', { method: 'HEAD' })
    expect(unknownHead.status).toBe(404)
    expect(await unknownHead.text()).toBe('')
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

  it('does not let a request escape the static root or follow symlinks', async () => {
    const response = await request('/%2e%2e/%2e%2e/etc/passwd')
    expect(response.status).toBe(404)
    expect(await response.text()).toContain('shell')

    const linkPath = join(root, 'leaked.txt')
    symlinkSync('/etc/hosts', linkPath)
    try {
      const symlinkRes = await request('/leaked.txt')
      expect(symlinkRes.status).toBe(404)
      expect(symlinkRes.headers.get('content-type')).toContain('text/html')
      expect(await symlinkRes.text()).toContain('shell')
    } finally {
      rmSync(linkPath, { force: true })
    }
  })

  it('rejects null bytes in paths with 400 and security headers', async () => {
    const response = await request('/%00')

    expect(response.status).toBe(400)
    expect(response.headers.get('x-frame-options')).toBe('DENY')
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
  })

  it('does not double-decode encoded query characters or expand $ replacement sequences', async () => {
    const encodedQuery = await request('/db/games%3Ffoo')
    expect(encodedQuery.status).toBe(404)
    const encodedHtml = await encodedQuery.text()
    expect(encodedHtml).toContain('<meta name="robots" content="noindex,follow" />')

    const dollarRes = await request('/%24%27/%24%27')
    expect(dollarRes.status).toBe(404)
    const dollarHtml = await dollarRes.text()
    expect(dollarHtml.split('<body>shell</body>').length).toBe(2)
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

  it('serves precompressed Brotli or gzip assets according to Accept-Encoding', async () => {
    const plainRes = await request('/assets/bundle-xyz789.js')
    expect(plainRes.status).toBe(200)
    expect(plainRes.headers.get('content-encoding')).toBeNull()
    expect(plainRes.headers.get('vary')).toBe('Accept-Encoding')
    const plainBytes = new Uint8Array(await plainRes.arrayBuffer())
    expect(Number(plainRes.headers.get('content-length'))).toBe(plainBytes.byteLength)

    const brRes = await request('/assets/bundle-xyz789.js', {
      headers: { 'accept-encoding': 'gzip, deflate, br' },
    })
    expect(brRes.status).toBe(200)
    expect(brRes.headers.get('content-encoding')).toBe('br')
    expect(brRes.headers.get('vary')).toBe('Accept-Encoding')
    expect(brRes.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
    const brBytes = new Uint8Array(await brRes.arrayBuffer())
    expect(Number(brRes.headers.get('content-length'))).toBe(brBytes.byteLength)
    expect(brBytes.byteLength).toBeLessThan(plainBytes.byteLength)
    expect(brotliDecompressSync(brBytes).toString()).toContain('hello-world')

    const gzRes = await request('/assets/bundle-xyz789.js', {
      headers: { 'accept-encoding': 'br;q=0, gzip;q=1' },
    })
    expect(gzRes.status).toBe(200)
    expect(gzRes.headers.get('content-encoding')).toBe('gzip')
    expect(gzRes.headers.get('vary')).toBe('Accept-Encoding')
    const gzBytes = new Uint8Array(await gzRes.arrayBuffer())
    expect(Number(gzRes.headers.get('content-length'))).toBe(gzBytes.byteLength)
    expect(gzBytes.byteLength).toBeLessThan(plainBytes.byteLength)
    expect(new TextDecoder().decode(Bun.gunzipSync(gzBytes))).toContain('hello-world')

    const headBr = await request('/assets/bundle-xyz789.js', {
      method: 'HEAD',
      headers: { 'accept-encoding': 'br' },
    })
    expect(headBr.status).toBe(200)
    expect(headBr.headers.get('content-encoding')).toBe('br')
    expect(Number(headBr.headers.get('content-length'))).toBe(brBytes.byteLength)
    expect(await headBr.text()).toBe('')

    const smallRes = await request('/assets/app-abc123.js', {
      headers: { 'accept-encoding': 'br, gzip' },
    })
    expect(smallRes.headers.get('content-encoding')).toBeNull()
    expect(smallRes.headers.get('vary')).toBe('Accept-Encoding')
    expect(await smallRes.text()).toBe('console.log("app")')

    const sidecarRes = await request('/assets/bundle-xyz789.js.br')
    expect(sidecarRes.status).toBe(404)
    expect(sidecarRes.headers.get('content-type')).toContain('text/html')

    const imageRes = await request('/images/lexot.webp', {
      headers: { 'accept-encoding': 'br, gzip' },
    })
    expect(imageRes.headers.get('content-encoding')).toBeNull()
    expect(imageRes.headers.get('vary')).toBeNull()
  })

  it('respects q-weights, wildcards, and ignores invalid qvalues in Accept-Encoding', () => {
    expect(parseAcceptedEncodings('gzip, deflate, br')).toEqual(['br', 'gzip'])
    expect(parseAcceptedEncodings('br;q=0.5, gzip;q=0.9')).toEqual(['gzip', 'br'])
    expect(parseAcceptedEncodings('br;q=0, *;q=0.5')).toEqual(['gzip'])
    expect(parseAcceptedEncodings('br;q=0, gzip;q=0')).toEqual([])
    expect(parseAcceptedEncodings('br;q=, *;q=0.5')).toEqual(['br', 'gzip'])
    expect(parseAcceptedEncodings('br;q=0.5=1, gzip;q=0x1')).toEqual([])
    expect(parseAcceptedEncodings(null)).toEqual([])
  })
})

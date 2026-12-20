import { describe, expect, it } from 'bun:test'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildSecurityHeaders } from '../security-headers'

const INDEX_HTML_PATH = join(import.meta.dir, '..', '..', 'index.html')

/** Хеш считается от точного текста тега <script> без атрибутов — так же, как это делает браузер. */
function inlineScriptHash(): string {
  const html = readFileSync(INDEX_HTML_PATH, 'utf8')
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? ''
  return `'sha256-${createHash('sha256').update(script, 'utf8').digest('base64')}'`
}

describe('buildSecurityHeaders (frontend)', () => {
  it('sets hardening headers on every response', () => {
    const headers = buildSecurityHeaders(false)

    expect(headers['X-Content-Type-Options']).toBe('nosniff')
    expect(headers['X-Frame-Options']).toBe('DENY')
    expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin')
    expect(headers['Permissions-Policy']).toBe('camera=(), microphone=(), geolocation=()')
    expect(headers['Cross-Origin-Opener-Policy']).toBe('same-origin')
  })

  it('omits CSP outside production', () => {
    expect(buildSecurityHeaders(false)['Content-Security-Policy']).toBeUndefined()
  })

  it('adds a CSP and HSTS in production allowing self-hosted fonts and same-origin connections', () => {
    const headers = buildSecurityHeaders(true)
    const csp = headers['Content-Security-Policy']

    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain("font-src 'self'")
    expect(csp).not.toContain('fonts.googleapis.com')
    expect(csp).not.toContain('fonts.gstatic.com')
    expect(csp).toContain("connect-src 'self'")
    expect(csp).toContain('frame-src https://artifacts.le-xot.dev')
    expect(csp).toContain("frame-ancestors 'none'")
    expect(headers['Strict-Transport-Security']).toBe('max-age=31536000; includeSubDomains')
  })

  it('allows Telegram to frame the Mini App page', () => {
    const headers = buildSecurityHeaders(true, { telegramMiniApp: true })
    const csp = headers['Content-Security-Policy'] ?? ''

    expect(headers['X-Frame-Options']).toBeUndefined()
    expect(csp).toContain('frame-ancestors https://web.telegram.org https://*.telegram.org')
    expect(csp).toContain('https://telegram.org/js/telegram-web-app.js')
    expect(csp).not.toContain("frame-ancestors 'none'")
  })

  it('keeps the site unframeable and without third-party scripts', () => {
    const csp = buildSecurityHeaders(true)['Content-Security-Policy'] ?? ''

    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).not.toContain('telegram.org')
  })

  it.skipIf(!existsSync(INDEX_HTML_PATH))('allows the inline boot script from index.html', () => {
    const csp = buildSecurityHeaders(true)['Content-Security-Policy']

    expect(csp).toContain(inlineScriptHash())
  })
})

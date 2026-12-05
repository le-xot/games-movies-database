import { describe, expect, it } from 'bun:test'
import { buildSecurityHeaders } from '../security-headers'

describe('buildSecurityHeaders (backend API)', () => {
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

  it('sets a strict API-only CSP in production', () => {
    const csp = buildSecurityHeaders(true)['Content-Security-Policy']

    expect(csp).toBe("default-src 'none'; frame-ancestors 'none'")
  })
})

import { describe, expect, it } from 'bun:test'
import {
  clearCookie,
  clearTokenCookies,
  CROSS_SITE_TOKEN_TTL_SECONDS,
  serializeCookie,
  serializeTokenCookie,
  TOKEN_TTL_SECONDS,
} from '@backend/gateway/cookies'

describe('serializeCookie', () => {
  it('builds an httpOnly session cookie', () => {
    expect(
      serializeCookie('token', 'abc', {
        httpOnly: true,
        sameSite: 'lax',
        secure: true,
        path: '/',
        maxAge: 1000,
      }),
    ).toBe('token=abc; Path=/; Max-Age=1000; HttpOnly; Secure; SameSite=Lax')
  })

  it('omits flags that were not asked for', () => {
    expect(serializeCookie('twitch_linking', '1', { path: '/', httpOnly: false })).toBe(
      'twitch_linking=1; Path=/',
    )
  })
})

describe('clearCookie', () => {
  it('expires the cookie immediately', () => {
    expect(clearCookie('token')).toBe('token=; Path=/; Max-Age=0')
  })
})

describe('token cookie helpers', () => {
  it('serializes standard and cross-site session cookies', () => {
    expect(serializeTokenCookie('jwt', { production: false })).toBe(
      `token=jwt; Path=/; Max-Age=${TOKEN_TTL_SECONDS}; HttpOnly; SameSite=Lax`,
    )
    expect(serializeTokenCookie('jwt', { production: true })).toBe(
      `token=jwt; Path=/; Max-Age=${TOKEN_TTL_SECONDS}; HttpOnly; Secure; SameSite=Lax`,
    )
    expect(serializeTokenCookie('jwt', { production: false, crossSite: true })).toBe(
      `token=jwt; Path=/; Max-Age=${CROSS_SITE_TOKEN_TTL_SECONDS}; HttpOnly; Secure; SameSite=None; Partitioned`,
    )
  })

  it('clears both standard and partitioned session cookies in dev and production', () => {
    expect(clearTokenCookies(false)).toEqual([
      'token=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax',
      'token=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned',
    ])
    expect(clearTokenCookies(true)).toEqual([
      'token=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax',
      'token=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned',
    ])
  })
})

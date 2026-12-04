import { describe, expect, it, mock } from 'bun:test'
import { createTestGateway } from '@backend/__tests__/helpers/gateway-stub'
import type { GatewayUser } from '@backend/gateway/auth'
import type { TelegramProfile } from '@backend/gateway/auth-oauth'

const USER: GatewayUser = {
  id: 'user-1',
  login: 'le-xot',
  role: 'USER',
  profileImageUrl: '',
  color: '#000000',
  hasCustomAvatar: false,
  avatarFrameId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
}

function build(
  options: {
    user?: GatewayUser | null
    exchangeTwitch?: unknown
    webAppProfile?: TelegramProfile | null
  } = {},
) {
  const exchangeTwitch = options.exchangeTwitch ?? mock(async () => 'jwt-token')
  const gateway = createTestGateway({
    auth: { resolve: async () => options.user ?? null },
    oauth: {
      exchangeTwitch: exchangeTwitch as never,
      exchangeKick: async () => 'jwt-token',
      linkTwitch: async () => {},
      linkKick: async () => {},
      createTelegramRequest: () => ({
        url: 'https://oauth.telegram.org/auth?x=1',
        state: 'tg-state',
        codeVerifier: 'tg-verifier',
      }),
      exchangeTelegram: async () => ({
        id: '1',
        firstName: 'Lesha',
      }),
      loginTelegram: async () => 'jwt-token',
      linkTelegram: async () => {},
      verifyTelegramWebApp: () => options.webAppProfile ?? null,
    },
  })

  return { gateway, exchangeTwitch }
}

function request(path: string, init: RequestInit = {}, cookie?: string) {
  return new Request(`http://localhost${path}`, {
    ...init,
    headers: { ...(cookie ? { cookie } : {}), ...(init.headers ?? {}) },
  })
}

describe('OAuth: twitch', () => {
  it('redirects to Twitch and stores the state cookie', async () => {
    const response = await build().gateway.handle(request('/auth/twitch'))

    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toContain('id.twitch.tv/oauth2/authorize')
    expect(response.headers.get('location')).toContain('client_id=twitch-client')
    expect(response.headers.getSetCookie().join(';')).toContain('twitch_state=')
  })

  it('requires a session to start linking', async () => {
    const response = await build().gateway.handle(request('/auth/twitch/link'))

    expect(response.status).toBe(401)
  })

  it('marks the linking cookie when a session exists', async () => {
    const response = await build({ user: USER }).gateway.handle(
      request('/auth/twitch/link', {}, 'token=jwt'),
    )

    expect(response.status).toBe(302)
    expect(response.headers.getSetCookie().join(';')).toContain('twitch_linking=1')
  })

  it('rejects a callback with the wrong state', async () => {
    const response = await build().gateway.handle(
      request(
        '/auth/twitch/callback',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: 'c', state: 'forged' }),
        },
        'twitch_state=real',
      ),
    )

    expect(response.status).toBe(400)
    // Одноразовый state гасится и при неудаче: иначе он переживает подбор.
    expect(response.headers.getSetCookie().join(';')).toContain('twitch_state=;')
  })

  it('answers the link callback with a JSON body', async () => {
    const { gateway } = build({ user: USER })

    const response = await gateway.handle(
      request(
        '/auth/twitch/link',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: 'c', state: 'real' }),
        },
        'token=jwt; twitch_state=real',
      ),
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ success: true })
  })

  it('exchanges the code and sets the session cookie', async () => {
    const { gateway, exchangeTwitch } = build()

    const response = await gateway.handle(
      request(
        '/auth/twitch/callback',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: 'c', state: 'real' }),
        },
        'twitch_state=real',
      ),
    )

    expect(response.status).toBe(200)
    // Тело — JSON, а не текст: клиенты вроде openapi-fetch всегда парсят JSON
    // и падали с `SyntaxError` на строке `Authentication successful`.
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(await response.json()).toEqual({ success: true })
    expect(response.headers.getSetCookie().join(';')).toContain('token=jwt-token')
    expect(exchangeTwitch).toHaveBeenCalledWith('c')
  })
})

describe('OAuth: kick', () => {
  it('redirects with PKCE challenge and verifier cookie', async () => {
    const response = await build().gateway.handle(request('/auth/kick'))

    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toContain('code_challenge_method=S256')
    expect(response.headers.getSetCookie().join(';')).toContain('kick_code_verifier=')
    expect(response.headers.getSetCookie().join(';')).toContain('kick_state=')
  })

  it('rejects a callback without a code verifier', async () => {
    const response = await build().gateway.handle(
      request('/auth/kick/callback', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: 'c', state: 's' }),
      }),
    )

    expect(response.status).toBe(400)
  })
})

describe('OAuth: telegram', () => {
  it('redirects and stores the OIDC cookies', async () => {
    const response = await build().gateway.handle(request('/auth/telegram'))

    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('https://oauth.telegram.org/auth?x=1')
    expect(response.headers.getSetCookie().join(';')).toContain('tg_oidc_state=')
  })

  it('redirects back with an error instead of failing the page', async () => {
    const response = await build().gateway.handle(
      request('/auth/telegram/oidc/callback?error=access_denied'),
    )

    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toContain('mode=login')
    expect(response.headers.get('location')).toContain('error=')
  })

  it('logs in by exchanging the code', async () => {
    const response = await build().gateway.handle(
      request(
        '/auth/telegram/oidc/callback?code=c&state=st',
        {},
        'tg_oidc_state=st; tg_oidc_verifier=v',
      ),
    )

    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toContain('mode=login')
    expect(response.headers.getSetCookie().join(';')).toContain('token=jwt-token')
  })
})

describe('OAuth: telegram webapp', () => {
  const PROFILE: TelegramProfile = { id: '42', firstName: 'Иван', username: 'ivan' }

  function post(body: unknown) {
    return request('/auth/telegram/webapp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  }

  it('logs in and sets the token cookie for a valid initData', async () => {
    const response = await build({ webAppProfile: PROFILE }).gateway.handle(
      post({ initData: 'query_id=1&hash=abc' }),
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ success: true })

    // Фрейм Telegram Web — чужой домен, поэтому cookie должна быть кросс-сайтовой.
    const cookie = response.headers.getSetCookie().join(';')
    expect(cookie).toContain('token=jwt-token')
    expect(cookie).toContain('SameSite=None')
    expect(cookie).toContain('Secure')
  })

  it('answers 401 when the signature does not check out', async () => {
    const response = await build().gateway.handle(post({ initData: 'query_id=1&hash=bad' }))

    expect(response.status).toBe(401)
  })

  it('rejects an empty initData before touching Telegram', async () => {
    const response = await build({ webAppProfile: PROFILE }).gateway.handle(post({ initData: '' }))

    expect(response.status).toBe(400)
  })
})

describe('OAuth: dev login', () => {
  it('sets the session cookie in development when loginDev is provided', async () => {
    const gateway = createTestGateway({
      oauth: {
        exchangeTwitch: async () => 'jwt',
        exchangeKick: async () => 'jwt',
        linkTwitch: async () => {},
        linkKick: async () => {},
        createTelegramRequest: () => ({ url: 'https://t.me', state: 's', codeVerifier: 'v' }),
        exchangeTelegram: async () => ({ id: '1', firstName: 'A' }),
        loginTelegram: async () => 'jwt',
        linkTelegram: async () => {},
        verifyTelegramWebApp: () => null,
        loginDev: async () => 'dev-jwt-token',
      },
      oauthConfig: {
        twitchClientId: 'twitch-client',
        twitchCallbackUrl: 'http://localhost:5173/auth/callback/twitch',
        kickClientId: 'kick-client',
        kickCallbackUrl: 'http://localhost:5173/auth/callback/kick',
        telegramCallbackUrl: 'http://localhost:5173/auth/callback/telegram',
        production: false,
      },
    })

    const response = await gateway.handle(request('/auth/dev', { method: 'POST' }))

    expect(response.status).toBe(200)
    expect(response.headers.getSetCookie().join(';')).toContain('token=dev-jwt-token')
  })

  it('answers 404 in production even when loginDev is present', async () => {
    const gateway = createTestGateway({
      oauth: {
        exchangeTwitch: async () => 'jwt',
        exchangeKick: async () => 'jwt',
        linkTwitch: async () => {},
        linkKick: async () => {},
        createTelegramRequest: () => ({ url: 'https://t.me', state: 's', codeVerifier: 'v' }),
        exchangeTelegram: async () => ({ id: '1', firstName: 'A' }),
        loginTelegram: async () => 'jwt',
        linkTelegram: async () => {},
        verifyTelegramWebApp: () => null,
        loginDev: async () => 'dev-jwt-token',
      },
      oauthConfig: {
        twitchClientId: 'twitch-client',
        twitchCallbackUrl: 'http://localhost:5173/auth/callback/twitch',
        kickClientId: 'kick-client',
        kickCallbackUrl: 'http://localhost:5173/auth/callback/kick',
        telegramCallbackUrl: 'http://localhost:5173/auth/callback/telegram',
        production: true,
      },
    })

    const response = await gateway.handle(request('/auth/dev', { method: 'POST' }))

    expect(response.status).toBe(404)
  })
})

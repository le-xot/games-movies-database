import { describe, expect, it, mock } from 'bun:test'
import crypto from 'node:crypto'
import { createTestGateway } from '@backend/__tests__/helpers/gateway-stub'
import { ACCOUNT_MERGE_COOKIE } from '@backend/gateway/cookies'
import { ForbiddenError } from '@backend/utils/errors'
import type { GatewayUser } from '@backend/gateway/auth'
import type { TelegramProfile } from '@backend/gateway/auth-oauth'
import type { OAuthLinkOutcome } from '@backend/gateway/auth-oauth-helpers'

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
    exchangeGitHub?: unknown
    linkTwitch?: unknown
    linkGitHub?: unknown
    linkTelegram?: unknown
    githubClientId?: string
    webAppProfile?: TelegramProfile | null
  } = {},
) {
  const exchangeTwitch = options.exchangeTwitch ?? mock(async () => 'jwt-token')
  const exchangeGitHub = options.exchangeGitHub ?? mock(async () => 'jwt-token')
  const linkTwitch =
    options.linkTwitch ?? mock(async (): Promise<OAuthLinkOutcome> => ({ status: 'linked' }))
  const linkGitHub =
    options.linkGitHub ?? mock(async (): Promise<OAuthLinkOutcome> => ({ status: 'linked' }))
  const linkTelegram =
    options.linkTelegram ?? mock(async (): Promise<OAuthLinkOutcome> => ({ status: 'linked' }))
  const gateway = createTestGateway({
    auth: { resolve: async () => options.user ?? null },
    oauth: {
      exchangeTwitch: exchangeTwitch as never,
      exchangeKick: async () => 'jwt-token',
      exchangeGitHub: exchangeGitHub as never,
      linkTwitch: linkTwitch as never,
      linkKick: async () => ({ status: 'linked' }),
      linkGitHub: linkGitHub as never,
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
      linkTelegram: linkTelegram as never,
      verifyTelegramWebApp: () => options.webAppProfile ?? null,
    },
    ...(options.githubClientId !== undefined
      ? {
          oauthConfig: {
            twitchClientId: 'twitch-client',
            twitchCallbackUrl: 'http://localhost/api/auth/twitch/callback',
            kickClientId: 'kick-client',
            kickCallbackUrl: 'http://localhost/api/auth/kick/callback',
            githubClientId: options.githubClientId,
            githubCallbackUrl: 'http://localhost/auth/callback/github',
            telegramCallbackUrl: 'http://localhost/auth/callback/telegram',
            production: false,
          },
        }
      : {}),
  })

  return { gateway, exchangeTwitch, exchangeGitHub, linkGitHub }
}

function request(path: string, init: RequestInit = {}, cookie?: string) {
  const headers = new Headers(init.headers)
  if (cookie && !headers.has('cookie')) headers.set('cookie', cookie)
  return new Request(`http://localhost${path}`, { ...init, headers })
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
    expect(await response.json()).toEqual({ success: true, mergeRequired: false })
  })

  it('sets an HttpOnly merge cookie and signals mergeRequired on Twitch link conflict', async () => {
    const { gateway } = build({
      user: USER,
      linkTwitch: mock(async () => ({ status: 'merge_required', mergeToken: 'merge-tok-1' })),
    })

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
    expect(await response.json()).toEqual({ success: true, mergeRequired: true })
    const mergeCookie = response.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith(`${ACCOUNT_MERGE_COOKIE}=merge-tok-1`))
    expect(mergeCookie).toBeDefined()
    expect(mergeCookie).toContain('HttpOnly')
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

  it('rejects a callback without a code verifier and clears cookies', async () => {
    const response = await build().gateway.handle(
      request(
        '/auth/kick/callback',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: 'c', state: 's' }),
        },
        'kick_state=s',
      ),
    )

    expect(response.status).toBe(400)
    expect(response.headers.getSetCookie().join(';')).toContain('kick_state=;')
  })
})

describe('OAuth: github', () => {
  it('redirects to GitHub with matching PKCE S256 challenge, HttpOnly cookies, and clears stale linking cookie', async () => {
    const response = await build().gateway.handle(request('/auth/github'))

    expect(response.status).toBe(302)
    const location = new URL(response.headers.get('location') ?? '')
    expect(`${location.origin}${location.pathname}`).toBe(
      'https://github.com/login/oauth/authorize',
    )
    expect(location.searchParams.get('client_id')).toBe('github-client')
    expect(location.searchParams.get('scope')).toBe('read:user')
    expect(location.searchParams.get('code_challenge_method')).toBe('S256')

    const setCookies = response.headers.getSetCookie()
    const verifierCookie = setCookies.find((c) => c.startsWith('github_code_verifier='))
    const stateCookie = setCookies.find((c) => c.startsWith('github_state='))
    const clearLinkingCookie = setCookies.find((c) => c.startsWith('github_linking=;'))

    expect(verifierCookie).toContain('HttpOnly')
    expect(stateCookie).toContain('HttpOnly')
    expect(clearLinkingCookie).toBeDefined()

    const verifier = decodeURIComponent(verifierCookie!.split(';')[0]!.split('=')[1]!)
    const state = decodeURIComponent(stateCookie!.split(';')[0]!.split('=')[1]!)
    const expectedChallenge = crypto.createHash('sha256').update(verifier).digest('base64url')
    expect(location.searchParams.get('code_challenge')).toBe(expectedChallenge)
    expect(location.searchParams.get('state')).toBe(state)
  })

  it('answers 503 when GitHub OAuth is not configured', async () => {
    const response = await build({ githubClientId: '' }).gateway.handle(request('/auth/github'))

    expect(response.status).toBe(503)
  })

  it('requires a session to start linking', async () => {
    const response = await build().gateway.handle(request('/auth/github/link'))

    expect(response.status).toBe(401)
  })

  it('marks the linking cookie as JS-readable when a session exists', async () => {
    const response = await build({ user: USER }).gateway.handle(
      request('/auth/github/link', {}, 'token=jwt'),
    )

    expect(response.status).toBe(302)
    const setCookies = response.headers.getSetCookie()
    const linkingCookie = setCookies.find((c) => c.startsWith('github_linking=1'))
    expect(linkingCookie).toBeDefined()
    expect(linkingCookie).not.toContain('HttpOnly')
    expect(setCookies.find((c) => c.startsWith('github_code_verifier='))).toContain('HttpOnly')
    expect(setCookies.find((c) => c.startsWith('github_state='))).toContain('HttpOnly')
  })

  it('rejects an empty code in the callback payload', async () => {
    const response = await build().gateway.handle(
      request(
        '/auth/github/callback',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: '', state: 'real' }),
        },
        'github_state=real; github_code_verifier=ver',
      ),
    )

    expect(response.status).toBe(400)
  })

  it('rejects POST /auth/github/link when unauthenticated', async () => {
    const response = await build().gateway.handle(
      request(
        '/auth/github/link',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: 'c', state: 'real' }),
        },
        'github_state=real; github_code_verifier=ver',
      ),
    )

    expect(response.status).toBe(401)
  })

  it('rejects a callback without a code verifier and clears cookies', async () => {
    const response = await build().gateway.handle(
      request(
        '/auth/github/callback',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: 'c', state: 's' }),
        },
        'github_state=s',
      ),
    )

    expect(response.status).toBe(400)
    expect(response.headers.getSetCookie().join(';')).toContain('github_state=;')
  })

  it('rejects a callback with the wrong state', async () => {
    const response = await build().gateway.handle(
      request(
        '/auth/github/callback',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: 'c', state: 'forged' }),
        },
        'github_state=real; github_code_verifier=ver',
      ),
    )

    expect(response.status).toBe(400)
    expect(response.headers.getSetCookie().join(';')).toContain('github_state=;')
  })

  it('exchanges the code and sets the session cookie', async () => {
    const { gateway, exchangeGitHub } = build()

    const response = await gateway.handle(
      request(
        '/auth/github/callback',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: 'c', state: 'real' }),
        },
        'github_state=real; github_code_verifier=ver',
      ),
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ success: true })
    expect(response.headers.getSetCookie().join(';')).toContain('token=jwt-token')
    expect(exchangeGitHub).toHaveBeenCalledWith('c', 'ver')
  })

  it('links the GitHub account for an authenticated user', async () => {
    const { gateway, linkGitHub } = build({ user: USER })

    const response = await gateway.handle(
      request(
        '/auth/github/link',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: 'c', state: 'real' }),
        },
        'token=jwt; github_state=real; github_code_verifier=ver',
      ),
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ success: true, mergeRequired: false })
    expect(linkGitHub).toHaveBeenCalledWith(USER.id, 'c', 'ver', undefined)
  })

  it('sets the merge cookie and returns mergeRequired=true when GitHub belongs to another user', async () => {
    const linkGitHub = mock(async () => ({ status: 'merge_required', mergeToken: 'gh-merge' }))
    const { gateway } = build({ user: USER, linkGitHub })

    const response = await gateway.handle(
      request(
        '/auth/github/link',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: 'c', state: 'real' }),
        },
        `token=jwt; github_state=real; github_code_verifier=ver; ${ACCOUNT_MERGE_COOKIE}=prev`,
      ),
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ success: true, mergeRequired: true })
    expect(linkGitHub).toHaveBeenCalledWith(USER.id, 'c', 'ver', 'prev')
    expect(response.headers.getSetCookie().join(';')).toContain(`${ACCOUNT_MERGE_COOKIE}=gh-merge`)
  })
})

describe('OAuth: telegram', () => {
  it('redirects, stores OIDC cookies, and clears stale linking cookie', async () => {
    const response = await build().gateway.handle(request('/auth/telegram'))

    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('https://oauth.telegram.org/auth?x=1')
    const setCookie = response.headers.getSetCookie().join(';')
    expect(setCookie).toContain('tg_oidc_state=')
    expect(setCookie).toContain('tg_oidc_linking=;')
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

  it('redirects with mode=merge and sets HttpOnly merge cookie on Telegram link conflict', async () => {
    const { gateway } = build({
      user: USER,
      linkTelegram: mock(async () => ({ status: 'merge_required', mergeToken: 'tg-merge-tok' })),
    })

    const response = await gateway.handle(
      request(
        '/auth/telegram/oidc/callback?code=c&state=st',
        {},
        'token=jwt; tg_oidc_state=st; tg_oidc_verifier=v; tg_oidc_linking=1',
      ),
    )

    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe(
      'http://localhost/auth/callback/telegram?mode=merge',
    )
    const mergeCookie = response.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith(`${ACCOUNT_MERGE_COOKIE}=tg-merge-tok`))
    expect(mergeCookie).toBeDefined()
    expect(mergeCookie).toContain('HttpOnly')
  })

  it('maps ForbiddenError to admin_merge_forbidden error code on Telegram link', async () => {
    const { gateway } = build({
      user: USER,
      linkTelegram: mock(async () => {
        throw new ForbiddenError('admin forbidden')
      }),
    })

    const response = await gateway.handle(
      request(
        '/auth/telegram/oidc/callback?code=c&state=st',
        {},
        'token=jwt; tg_oidc_state=st; tg_oidc_verifier=v; tg_oidc_linking=1',
      ),
    )

    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toContain('mode=link')
    expect(response.headers.get('location')).toContain('error=admin_merge_forbidden')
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

    // Фрейм Telegram Web — чужой домен, поэтому cookie должна быть кросс-сайтовой и Partitioned.
    const cookie = response.headers.getSetCookie().join(';')
    expect(cookie).toContain('token=jwt-token')
    expect(cookie).toContain('SameSite=None')
    expect(cookie).toContain('Secure')
    expect(cookie).toContain('Partitioned')
    expect(cookie).toContain('Max-Age=86400')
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
        exchangeGitHub: async () => 'jwt',
        linkTwitch: async () => ({ status: 'linked' }),
        linkKick: async () => ({ status: 'linked' }),
        linkGitHub: async () => ({ status: 'linked' }),
        createTelegramRequest: () => ({ url: 'https://t.me', state: 's', codeVerifier: 'v' }),
        exchangeTelegram: async () => ({ id: '1', firstName: 'A' }),
        loginTelegram: async () => 'jwt',
        linkTelegram: async () => ({ status: 'linked' }),
        verifyTelegramWebApp: () => null,
        loginDev: async () => 'dev-jwt-token',
      },
      oauthConfig: {
        twitchClientId: 'twitch-client',
        twitchCallbackUrl: 'http://localhost:5173/auth/callback/twitch',
        kickClientId: 'kick-client',
        kickCallbackUrl: 'http://localhost:5173/auth/callback/kick',
        githubClientId: 'github-client',
        githubCallbackUrl: 'http://localhost:5173/auth/callback/github',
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
        exchangeGitHub: async () => 'jwt',
        linkTwitch: async () => ({ status: 'linked' }),
        linkKick: async () => ({ status: 'linked' }),
        linkGitHub: async () => ({ status: 'linked' }),
        createTelegramRequest: () => ({ url: 'https://t.me', state: 's', codeVerifier: 'v' }),
        exchangeTelegram: async () => ({ id: '1', firstName: 'A' }),
        loginTelegram: async () => 'jwt',
        linkTelegram: async () => ({ status: 'linked' }),
        verifyTelegramWebApp: () => null,
        loginDev: async () => 'dev-jwt-token',
      },
      oauthConfig: {
        twitchClientId: 'twitch-client',
        twitchCallbackUrl: 'http://localhost:5173/auth/callback/twitch',
        kickClientId: 'kick-client',
        kickCallbackUrl: 'http://localhost:5173/auth/callback/kick',
        githubClientId: 'github-client',
        githubCallbackUrl: 'http://localhost:5173/auth/callback/github',
        telegramCallbackUrl: 'http://localhost:5173/auth/callback/telegram',
        production: true,
      },
    })

    const response = await gateway.handle(request('/auth/dev', { method: 'POST' }))

    expect(response.status).toBe(404)
  })
})

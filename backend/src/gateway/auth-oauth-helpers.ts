import { t } from 'elysia'
import { clearCookie, serializeTokenCookie, type CookieOptions } from '@backend/gateway/cookies'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { assertOAuthState } from '@backend/modules/auth/auth.oauth-state'
import { RATE_LIMITS } from '@backend/utils/rate-limits'
import type { Authenticator } from '@backend/gateway/auth'

export const OAUTH_COOKIE_TTL_SECONDS = 600

export const CallbackDto = t.Object({
  code: t.String({ minLength: 1 }),
  state: t.String({ minLength: 1 }),
})

// `initData` — подписанная строка из Telegram, по ней и находится аккаунт.
export const TelegramWebAppAuthDto = t.Object({
  initData: t.String({ minLength: 1, maxLength: 8192 }),
})

export interface TelegramProfile {
  id: string
  username?: string | undefined
  firstName: string
  lastName?: string | undefined
  photoUrl?: string | undefined
}

export const LinkAccountResponseDTO = t.Object({
  success: t.Boolean(),
  mergeRequired: t.Boolean(),
})

export type OAuthLinkOutcome =
  | { status: 'linked' }
  | { status: 'merge_required'; mergeToken: string }

/** Провайдеры: всё, что требует сети и секретов, живёт за этим портом. */
export interface OAuthPort {
  exchangeTwitch(code: string): Promise<string>
  exchangeKick(code: string, codeVerifier: string): Promise<string>
  exchangeGitHub(code: string, codeVerifier: string): Promise<string>
  linkTwitch(userId: string, code: string, previousMergeToken?: string): Promise<OAuthLinkOutcome>
  linkKick(
    userId: string,
    code: string,
    codeVerifier: string,
    previousMergeToken?: string,
  ): Promise<OAuthLinkOutcome>
  linkGitHub(
    userId: string,
    code: string,
    codeVerifier: string,
    previousMergeToken?: string,
  ): Promise<OAuthLinkOutcome>
  createTelegramRequest(): { url: string; state: string; codeVerifier: string }
  exchangeTelegram(code: string, codeVerifier: string): Promise<TelegramProfile>
  loginTelegram(profile: TelegramProfile): Promise<string>
  linkTelegram(
    userId: string,
    profile: TelegramProfile,
    previousMergeToken?: string,
  ): Promise<OAuthLinkOutcome>
  verifyTelegramWebApp(initData: string): TelegramProfile | null
  loginDev?: () => Promise<string>
}

export interface OAuthConfig {
  twitchClientId: string
  twitchCallbackUrl: string
  kickClientId: string
  kickCallbackUrl: string
  githubClientId: string
  githubCallbackUrl: string
  telegramCallbackUrl: string
  production: boolean
}

export interface OAuthRouteDeps {
  oauth: OAuthPort
  auth: Authenticator
  rateLimit: RateLimiter
  config: OAuthConfig
}

/** Гасим одноразовые cookies после обмена. */
export function clearCookies(names: string[], production = false): string[] {
  const options: Omit<CookieOptions, 'maxAge'> = {
    sameSite: 'lax',
    secure: production,
  }
  return names.map((name) => clearCookie(name, options))
}

export function createOAuthRouteHelpers(rateLimit: RateLimiter, production: boolean) {
  const cookieOptions = (ttlSeconds: number, httpOnly = true): CookieOptions => ({
    httpOnly,
    sameSite: 'lax',
    secure: production,
    path: '/',
    maxAge: ttlSeconds,
  })

  const addCookies = (set: { headers: Record<string, unknown> }, cookies: string[]) => {
    set.headers['set-cookie'] = [
      ...((set.headers['set-cookie'] as string[] | undefined) ?? []),
      ...cookies,
    ]
  }

  const setToken = (
    set: { headers: Record<string, unknown> },
    token: string,
    options: { crossSite?: boolean } = {},
  ) => {
    addCookies(set, [serializeTokenCookie(token, { production, ...options })])
  }

  const verifyState = (
    ctx: { set: { headers: Record<string, unknown> } },
    cookieNames: string[],
    stored: string | undefined,
    received: string | undefined,
  ) => {
    try {
      assertOAuthState(stored, received)
    } finally {
      addCookies(ctx.set, clearCookies(cookieNames, production))
    }
  }

  const limit = rateLimitGuard(rateLimit, RATE_LIMITS.auth)
  const redirect = (url: string) => new Response(null, { status: 302, headers: { location: url } })

  return { cookieOptions, addCookies, setToken, verifyState, limit, redirect }
}

export type OAuthRouteHelpers = ReturnType<typeof createOAuthRouteHelpers>

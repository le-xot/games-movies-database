import crypto from 'node:crypto'
import { Elysia, t } from 'elysia'
import {
  authModels,
  readCookie,
  type Authenticator,
  requireAuthenticated,
} from '@backend/gateway/auth'
import { clearCookie, serializeCookie, type CookieOptions } from '@backend/gateway/cookies'
import { standardErrors, apiErrorModels } from '@backend/gateway/errors'
import { commonModels } from '@backend/gateway/models'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { assertOAuthState } from '@backend/modules/auth/auth.oauth-state'
import {
  TELEGRAM_OIDC_LINKING_COOKIE,
  TELEGRAM_OIDC_STATE_COOKIE,
  TELEGRAM_OIDC_TTL_SECONDS,
  TELEGRAM_OIDC_VERIFIER_COOKIE,
} from '@backend/modules/telegram/telegram.constants'
import {
  BadRequestError,
  HttpError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
} from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

const logger = new Logger('OAuth')

export const oauthModels = {
  CallbackDto: t.Object({
    code: t.String({ minLength: 1 }),
    state: t.String({ minLength: 1 }),
  }),
  // `initData` — подписанная строка из Telegram, по ней и находится аккаунт.
  // Верхняя граница с запасом: реальная строка — это query-string с профилем.
  TelegramWebAppAuthDto: t.Object({
    initData: t.String({ minLength: 1, maxLength: 8192 }),
  }),
}

export interface TelegramProfile {
  id: string
  username?: string | undefined
  firstName: string
  lastName?: string | undefined
  photoUrl?: string | undefined
}

/** Провайдеры: всё, что требует сети и секретов, живёт за этим портом. */
export interface OAuthPort {
  exchangeTwitch(code: string): Promise<string>
  exchangeKick(code: string, codeVerifier: string): Promise<string>
  exchangeGitHub(code: string, codeVerifier: string): Promise<string>
  linkTwitch(userId: string, code: string): Promise<void>
  linkKick(userId: string, code: string, codeVerifier: string): Promise<void>
  linkGitHub(userId: string, code: string, codeVerifier: string): Promise<void>
  createTelegramRequest(): { url: string; state: string; codeVerifier: string }
  exchangeTelegram(code: string, codeVerifier: string): Promise<TelegramProfile>
  loginTelegram(profile: TelegramProfile): Promise<string>
  linkTelegram(userId: string, profile: TelegramProfile): Promise<void>
  /**
   * Проверяет `initData` Telegram Mini App и отдаёт профиль.
   *
   * `null` — подпись, свежесть или формат не сошлись: наружу это уходит как 401
   * без подробностей, чтобы по ответу нельзя было подбирать подпись.
   */
  verifyTelegramWebApp(initData: string): TelegramProfile | null
  /** Только для локальной разработки (`NODE_ENV !== 'production'`). */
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

const OAUTH_COOKIE_TTL_SECONDS = 600
const TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60

export function oauthRoutes({ oauth, auth, rateLimit, config }: OAuthRouteDeps) {
  const cookieOptions = (ttlSeconds: number, httpOnly = true): CookieOptions => ({
    httpOnly,
    sameSite: 'lax',
    secure: config.production,
    path: '/',
    maxAge: ttlSeconds,
  })

  /**
   * Cookie сессии.
   *
   * `crossSite` нужен входу из Mini App: Telegram Web открывает страницу во
   * фрейме с другого домена, и `SameSite=Lax` туда не доедет. `SameSite=None`
   * браузеры принимают только вместе с `Secure`, поэтому флаг включается здесь,
   * а не по `NODE_ENV`.
   */
  const setToken = (
    set: { headers: Record<string, unknown> },
    token: string,
    options: { crossSite?: boolean } = {},
  ) => {
    const cookie = options.crossSite
      ? serializeCookie('token', token, {
          ...cookieOptions(TOKEN_TTL_SECONDS),
          sameSite: 'none',
          secure: true,
        })
      : serializeCookie('token', token, cookieOptions(TOKEN_TTL_SECONDS))

    set.headers['set-cookie'] = [
      ...((set.headers['set-cookie'] as string[] | undefined) ?? []),
      cookie,
    ]
  }

  /**
   * Проверяет state и в любом случае гасит одноразовые cookies: после неудачной
   * попытки они не должны переживать подбор (так было в Nest).
   */
  const verifyState = (
    ctx: { set: { headers: Record<string, unknown> } },
    cookieNames: string[],
    stored: string | undefined,
    received: string | undefined,
  ) => {
    try {
      assertOAuthState(stored, received)
    } finally {
      addCookies(ctx.set, clearCookies(cookieNames))
    }
  }

  const addCookies = (set: { headers: Record<string, unknown> }, cookies: string[]) => {
    set.headers['set-cookie'] = [
      ...((set.headers['set-cookie'] as string[] | undefined) ?? []),
      ...cookies,
    ]
  }

  const limit = rateLimitGuard(rateLimit, RATE_LIMITS.auth)

  const redirect = (url: string) => new Response(null, { status: 302, headers: { location: url } })

  const twitchUrl = (state: string) =>
    'https://id.twitch.tv/oauth2/authorize?' +
    `client_id=${encodeURIComponent(config.twitchClientId)}&` +
    `redirect_uri=${encodeURIComponent(config.twitchCallbackUrl)}&` +
    'response_type=code&' +
    'scope=user:read:email&' +
    `state=${encodeURIComponent(state)}`

  const kickUrl = (state: string, challenge: string) =>
    'https://id.kick.com/oauth/authorize?' +
    `client_id=${encodeURIComponent(config.kickClientId)}&` +
    `redirect_uri=${encodeURIComponent(config.kickCallbackUrl)}&` +
    'response_type=code&' +
    'scope=user:read&' +
    `code_challenge=${encodeURIComponent(challenge)}&` +
    'code_challenge_method=S256&' +
    `state=${encodeURIComponent(state)}`

  const githubUrl = (state: string, challenge: string) => {
    if (!config.githubClientId) {
      throw new ServiceUnavailableError('GitHub OAuth is not configured')
    }
    const params = new URLSearchParams({
      client_id: config.githubClientId,
      scope: 'read:user',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state,
      ...(config.githubCallbackUrl ? { redirect_uri: config.githubCallbackUrl } : {}),
    })
    return `https://github.com/login/oauth/authorize?${params.toString()}`
  }

  const createPkce = () => {
    const verifier = crypto.randomBytes(32).toString('base64url')
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url')
    const state = crypto.randomBytes(16).toString('hex')
    return { verifier, challenge, state }
  }

  return (
    new Elysia({ name: 'auth-oauth' })
      .model({ ...apiErrorModels, ...authModels, ...oauthModels, ...commonModels })
      // Хук уровня плагина: в опциях роута Elysia его игнорирует. Nest
      // документирует code/state/error как обязательные, но при отказе
      // пользователя `code` не приходит — подставляем пустые значения.
      .onTransform(({ query }) => {
        if (query.code === undefined) query.code = ''
        if (query.state === undefined) query.state = ''
        if (query.error === undefined) query.error = ''
      })
      .get(
        '/auth/twitch',
        async (ctx) => {
          await limit(ctx)
          const state = crypto.randomBytes(16).toString('hex')
          addCookies(ctx.set, [
            serializeCookie('twitch_state', state, cookieOptions(OAUTH_COOKIE_TTL_SECONDS)),
            clearCookie('twitch_linking'),
          ])

          return redirect(twitchUrl(state))
        },
        { response: { 302: t.Void(), ...standardErrors() } },
      )
      .get(
        '/auth/twitch/link',
        async (ctx) => {
          await limit(ctx)
          await requireAuthenticated(auth, ctx.request)
          const state = crypto.randomBytes(16).toString('hex')
          addCookies(ctx.set, [
            serializeCookie('twitch_state', state, cookieOptions(OAUTH_COOKIE_TTL_SECONDS)),
            serializeCookie('twitch_linking', '1', cookieOptions(OAUTH_COOKIE_TTL_SECONDS, false)),
          ])

          return redirect(twitchUrl(state))
        },
        { response: { 302: t.Void(), ...standardErrors() } },
      )
      .post(
        '/auth/twitch/callback',
        async (ctx) => {
          await limit(ctx)
          const body = ctx.body
          verifyState(
            ctx,
            ['twitch_state', 'twitch_linking'],
            readCookie(ctx.request.headers.get('cookie'), 'twitch_state'),
            body.state,
          )

          const token = await oauth.exchangeTwitch(body.code)
          setToken(ctx.set, token)
          ctx.set.status = 200

          return { success: true }
        },
        {
          body: 'CallbackDto' as const,
          response: { 200: 'SuccessResponseDTO' as const, ...standardErrors() },
        },
      )
      .post(
        '/auth/twitch/link',
        async (ctx) => {
          await limit(ctx)
          const user = await requireAuthenticated(auth, ctx.request)
          const body = ctx.body
          verifyState(
            ctx,
            ['twitch_state', 'twitch_linking'],
            readCookie(ctx.request.headers.get('cookie'), 'twitch_state'),
            body.state,
          )

          await oauth.linkTwitch(user.id, body.code)
          ctx.set.status = 200

          return { success: true }
        },
        {
          body: 'CallbackDto' as const,
          response: { 200: 'SuccessResponseDTO' as const, ...standardErrors() },
        },
      )
      .get(
        '/auth/kick',
        async (ctx) => {
          await limit(ctx)
          const { verifier, challenge, state } = createPkce()

          addCookies(ctx.set, [
            serializeCookie(
              'kick_code_verifier',
              verifier,
              cookieOptions(OAUTH_COOKIE_TTL_SECONDS),
            ),
            serializeCookie('kick_state', state, cookieOptions(OAUTH_COOKIE_TTL_SECONDS)),
            clearCookie('kick_linking'),
          ])

          return redirect(kickUrl(state, challenge))
        },
        { response: { 302: t.Void(), ...standardErrors() } },
      )
      .get(
        '/auth/kick/link',
        async (ctx) => {
          await limit(ctx)
          await requireAuthenticated(auth, ctx.request)
          const { verifier, challenge, state } = createPkce()

          addCookies(ctx.set, [
            serializeCookie(
              'kick_code_verifier',
              verifier,
              cookieOptions(OAUTH_COOKIE_TTL_SECONDS),
            ),
            serializeCookie('kick_state', state, cookieOptions(OAUTH_COOKIE_TTL_SECONDS)),
            serializeCookie('kick_linking', '1', cookieOptions(OAUTH_COOKIE_TTL_SECONDS, false)),
          ])

          return redirect(kickUrl(state, challenge))
        },
        { response: { 302: t.Void(), ...standardErrors() } },
      )
      .post(
        '/auth/kick/callback',
        async (ctx) => {
          await limit(ctx)
          const body = ctx.body
          const cookie = ctx.request.headers.get('cookie')
          const verifier = readCookie(cookie, 'kick_code_verifier')

          if (!verifier) throw new BadRequestError('Missing code verifier')
          verifyState(
            ctx,
            ['kick_state', 'kick_code_verifier', 'kick_linking'],
            readCookie(cookie, 'kick_state'),
            body.state,
          )

          const token = await oauth.exchangeKick(body.code, verifier)
          setToken(ctx.set, token)
          ctx.set.status = 200

          return { success: true }
        },
        {
          body: 'CallbackDto' as const,
          response: { 200: 'SuccessResponseDTO' as const, ...standardErrors() },
        },
      )
      .post(
        '/auth/kick/link',
        async (ctx) => {
          await limit(ctx)
          const user = await requireAuthenticated(auth, ctx.request)
          const body = ctx.body
          const cookie = ctx.request.headers.get('cookie')
          const verifier = readCookie(cookie, 'kick_code_verifier')

          if (!verifier) throw new BadRequestError('Missing code verifier')
          verifyState(
            ctx,
            ['kick_state', 'kick_code_verifier', 'kick_linking'],
            readCookie(cookie, 'kick_state'),
            body.state,
          )

          await oauth.linkKick(user.id, body.code, verifier)
          ctx.set.status = 200

          return { success: true }
        },
        {
          body: 'CallbackDto' as const,
          response: { 200: 'SuccessResponseDTO' as const, ...standardErrors() },
        },
      )
      .get(
        '/auth/github',
        async (ctx) => {
          await limit(ctx)
          const { verifier, challenge, state } = createPkce()
          const targetUrl = githubUrl(state, challenge)

          addCookies(ctx.set, [
            serializeCookie(
              'github_code_verifier',
              verifier,
              cookieOptions(OAUTH_COOKIE_TTL_SECONDS),
            ),
            serializeCookie('github_state', state, cookieOptions(OAUTH_COOKIE_TTL_SECONDS)),
            clearCookie('github_linking'),
          ])

          return redirect(targetUrl)
        },
        { response: { 302: t.Void(), ...standardErrors() } },
      )
      .get(
        '/auth/github/link',
        async (ctx) => {
          await limit(ctx)
          await requireAuthenticated(auth, ctx.request)
          const { verifier, challenge, state } = createPkce()
          const targetUrl = githubUrl(state, challenge)

          addCookies(ctx.set, [
            serializeCookie(
              'github_code_verifier',
              verifier,
              cookieOptions(OAUTH_COOKIE_TTL_SECONDS),
            ),
            serializeCookie('github_state', state, cookieOptions(OAUTH_COOKIE_TTL_SECONDS)),
            serializeCookie('github_linking', '1', cookieOptions(OAUTH_COOKIE_TTL_SECONDS, false)),
          ])

          return redirect(targetUrl)
        },
        { response: { 302: t.Void(), ...standardErrors() } },
      )
      .post(
        '/auth/github/callback',
        async (ctx) => {
          await limit(ctx)
          const body = ctx.body
          const cookie = ctx.request.headers.get('cookie')
          const verifier = readCookie(cookie, 'github_code_verifier')

          if (!verifier) {
            addCookies(
              ctx.set,
              clearCookies(['github_state', 'github_code_verifier', 'github_linking']),
            )
            throw new BadRequestError('Missing code verifier')
          }
          verifyState(
            ctx,
            ['github_state', 'github_code_verifier', 'github_linking'],
            readCookie(cookie, 'github_state'),
            body.state,
          )

          const token = await oauth.exchangeGitHub(body.code, verifier)
          setToken(ctx.set, token)
          ctx.set.status = 200

          return { success: true }
        },
        {
          body: 'CallbackDto' as const,
          response: { 200: 'SuccessResponseDTO' as const, ...standardErrors() },
        },
      )
      .post(
        '/auth/github/link',
        async (ctx) => {
          await limit(ctx)
          const user = await requireAuthenticated(auth, ctx.request)
          const body = ctx.body
          const cookie = ctx.request.headers.get('cookie')
          const verifier = readCookie(cookie, 'github_code_verifier')

          if (!verifier) {
            addCookies(
              ctx.set,
              clearCookies(['github_state', 'github_code_verifier', 'github_linking']),
            )
            throw new BadRequestError('Missing code verifier')
          }
          verifyState(
            ctx,
            ['github_state', 'github_code_verifier', 'github_linking'],
            readCookie(cookie, 'github_state'),
            body.state,
          )

          await oauth.linkGitHub(user.id, body.code, verifier)
          ctx.set.status = 200

          return { success: true }
        },
        {
          body: 'CallbackDto' as const,
          response: { 200: 'SuccessResponseDTO' as const, ...standardErrors() },
        },
      )
      .get(
        '/auth/telegram',
        async (ctx) => {
          await limit(ctx)
          const request = oauth.createTelegramRequest()
          addCookies(ctx.set, telegramCookies(request.state, request.codeVerifier, cookieOptions))

          return redirect(request.url)
        },
        { response: { 302: t.Void(), ...standardErrors() } },
      )
      .get(
        '/auth/telegram/link',
        async (ctx) => {
          await limit(ctx)
          await requireAuthenticated(auth, ctx.request)
          const request = oauth.createTelegramRequest()
          addCookies(
            ctx.set,
            telegramCookies(request.state, request.codeVerifier, cookieOptions, true),
          )

          return redirect(request.url)
        },
        { response: { 302: t.Void(), ...standardErrors() } },
      )
      .get(
        '/auth/telegram/oidc/callback',
        async (ctx) => {
          await limit(ctx)
          const query = ctx.query
          const cookie = ctx.request.headers.get('cookie')
          const storedState = readCookie(cookie, TELEGRAM_OIDC_STATE_COOKIE)
          const verifier = readCookie(cookie, TELEGRAM_OIDC_VERIFIER_COOKIE)
          const isLinking = readCookie(cookie, TELEGRAM_OIDC_LINKING_COOKIE) === '1'
          const mode = isLinking ? 'link' : 'login'

          addCookies(ctx.set, telegramClearCookies())

          try {
            if (query.error) throw new BadRequestError(`Telegram: ${query.error}`)
            assertOAuthState(storedState, query.state)
            if (!query.code || !verifier) throw new BadRequestError('Missing code or verifier')

            const profile = await oauth.exchangeTelegram(query.code, verifier)

            if (isLinking) {
              const user = await requireAuthenticated(auth, ctx.request)
              await oauth.linkTelegram(user.id, profile)

              return redirect(`${config.telegramCallbackUrl}?mode=link`)
            }

            const token = await oauth.loginTelegram(profile)
            setToken(ctx.set, token)

            return redirect(`${config.telegramCallbackUrl}?mode=login`)
          } catch (error) {
            const isClientError = error instanceof HttpError && error.statusCode < 500
            const clientMessage = isClientError ? error.message : 'Telegram authorization failed'
            if (isClientError) {
              logger.warn(`Telegram OIDC ${mode} failed: ${error.message}`)
            } else {
              logger.error(`Telegram OIDC ${mode} failed`, error)
            }
            const params = new URLSearchParams({ mode, error: clientMessage })

            return redirect(`${config.telegramCallbackUrl}?${params.toString()}`)
          }
        },
        {
          query: t.Object({
            code: t.String(),
            state: t.String(),
            error: t.String(),
          }),
          response: { 302: t.Void(), ...standardErrors() },
        },
      )
      // Вход из Telegram Mini App: браузерной навигации нет, `initData` приходит
      // подписанной строкой. Токен ставим той же cookie, что и OIDC-вход, —
      // дальше SPA живёт как обычно и не знает, откуда пришла сессия.
      .post(
        '/auth/telegram/webapp',
        async (ctx) => {
          await limit(ctx, RATE_LIMITS.telegramWebApp)

          const profile = oauth.verifyTelegramWebApp(ctx.body.initData)
          if (!profile) throw new UnauthorizedError('Не удалось подтвердить вход через Telegram')

          const token = await oauth.loginTelegram(profile)
          // Telegram Web встраивает Mini App во фрейм чужого домена — cookie
          // должна быть кросс-сайтовой, иначе следующий /me придёт гостем.
          setToken(ctx.set, token, { crossSite: true })

          return { success: true as const }
        },
        {
          body: 'TelegramWebAppAuthDto' as const,
          response: { 200: 'SuccessResponseDTO' as const, ...standardErrors() },
        },
      )
      .post(
        '/auth/dev',
        async (ctx) => {
          await limit(ctx, RATE_LIMITS.auth)
          if (config.production || !oauth.loginDev) {
            throw new NotFoundError('Not Found')
          }

          const token = await oauth.loginDev()
          setToken(ctx.set, token)

          return { success: true as const }
        },
        {
          response: { 200: 'SuccessResponseDTO' as const, ...standardErrors() },
        },
      )
  )
}

/** Гасим одноразовые cookies после успешного обмена — как это делал Nest. */
function clearCookies(names: string[]): string[] {
  return names.map((name) => clearCookie(name))
}

function telegramCookies(
  state: string,
  codeVerifier: string,
  options: (ttl: number, httpOnly?: boolean) => CookieOptions,
  linking = false,
): string[] {
  const ttl = TELEGRAM_OIDC_TTL_SECONDS
  const cookies = [
    serializeCookie(TELEGRAM_OIDC_STATE_COOKIE, state, options(ttl)),
    serializeCookie(TELEGRAM_OIDC_VERIFIER_COOKIE, codeVerifier, options(ttl)),
  ]

  if (linking) cookies.push(serializeCookie(TELEGRAM_OIDC_LINKING_COOKIE, '1', options(ttl, false)))

  return cookies
}

function telegramClearCookies(): string[] {
  return [
    TELEGRAM_OIDC_STATE_COOKIE,
    TELEGRAM_OIDC_VERIFIER_COOKIE,
    TELEGRAM_OIDC_LINKING_COOKIE,
  ].map((name) => clearCookie(name))
}

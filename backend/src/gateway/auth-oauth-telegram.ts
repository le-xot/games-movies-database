import { Elysia, t } from 'elysia'
import { authModels, readCookie, requireAuthenticated } from '@backend/gateway/auth'
import { clearCookies, oauthModels } from '@backend/gateway/auth-oauth-helpers'
import { clearCookie, serializeCookie, type CookieOptions } from '@backend/gateway/cookies'
import { apiErrorModels, standardErrors } from '@backend/gateway/errors'
import { commonModels } from '@backend/gateway/models'
import { assertOAuthState } from '@backend/modules/auth/auth.oauth-state'
import {
  TELEGRAM_OIDC_LINKING_COOKIE,
  TELEGRAM_OIDC_STATE_COOKIE,
  TELEGRAM_OIDC_TTL_SECONDS,
  TELEGRAM_OIDC_VERIFIER_COOKIE,
} from '@backend/modules/telegram/telegram.constants'
import { BadRequestError, HttpError, UnauthorizedError } from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'
import { RATE_LIMITS } from '@backend/utils/rate-limits'
import type { OAuthRouteDeps, OAuthRouteHelpers } from '@backend/gateway/auth-oauth-helpers'

const logger = new Logger('OAuth')

function telegramCookies(
  state: string,
  codeVerifier: string,
  options: (ttl: number, httpOnly?: boolean) => CookieOptions,
  production: boolean,
  linking = false,
): string[] {
  const ttl = TELEGRAM_OIDC_TTL_SECONDS
  const cookies = [
    serializeCookie(TELEGRAM_OIDC_STATE_COOKIE, state, options(ttl)),
    serializeCookie(TELEGRAM_OIDC_VERIFIER_COOKIE, codeVerifier, options(ttl)),
    linking
      ? serializeCookie(TELEGRAM_OIDC_LINKING_COOKIE, '1', options(ttl, false))
      : clearCookie(TELEGRAM_OIDC_LINKING_COOKIE, { secure: production, sameSite: 'lax' }),
  ]

  return cookies
}

function telegramClearCookies(production: boolean): string[] {
  return clearCookies(
    [TELEGRAM_OIDC_STATE_COOKIE, TELEGRAM_OIDC_VERIFIER_COOKIE, TELEGRAM_OIDC_LINKING_COOKIE],
    production,
  )
}

export function telegramOAuthRoutes(
  { oauth, auth, config }: Pick<OAuthRouteDeps, 'oauth' | 'auth' | 'config'>,
  { cookieOptions, addCookies, setToken, limit, redirect }: OAuthRouteHelpers,
) {
  return (
    new Elysia({ name: 'auth-oauth-telegram' })
      .model({ ...apiErrorModels, ...authModels, ...oauthModels, ...commonModels })
      // Хук уровня плагина: в опциях роута Elysia его игнорирует. При отказе
      // пользователя `code` не приходит — подставляем пустые значения.
      .onTransform(({ query }) => {
        if (query.code === undefined) query.code = ''
        if (query.state === undefined) query.state = ''
        if (query.error === undefined) query.error = ''
      })
      .get(
        '/auth/telegram',
        async (ctx) => {
          await limit(ctx)
          const request = oauth.createTelegramRequest()
          addCookies(
            ctx.set,
            telegramCookies(request.state, request.codeVerifier, cookieOptions, config.production),
          )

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
            telegramCookies(
              request.state,
              request.codeVerifier,
              cookieOptions,
              config.production,
              true,
            ),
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

          addCookies(ctx.set, telegramClearCookies(config.production))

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
  )
}

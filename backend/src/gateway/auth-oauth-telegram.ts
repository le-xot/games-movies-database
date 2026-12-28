import { Elysia, t } from 'elysia'
import { readCookie, requireAuthenticated } from '@backend/gateway/auth'
import { clearCookies, TelegramWebAppAuthDto } from '@backend/gateway/auth-oauth-helpers'
import {
  ACCOUNT_MERGE_COOKIE,
  clearCookie,
  serializeAccountMergeCookie,
  serializeCookie,
  type CookieOptions,
} from '@backend/gateway/cookies'
import { publicErrors, standardErrors } from '@backend/gateway/errors'
import { SuccessResponseDTO } from '@backend/gateway/models'
import { assertOAuthState } from '@backend/modules/auth/auth.oauth-state'
import {
  TELEGRAM_OIDC_LINKING_COOKIE,
  TELEGRAM_OIDC_STATE_COOKIE,
  TELEGRAM_OIDC_TTL_SECONDS,
  TELEGRAM_OIDC_VERIFIER_COOKIE,
} from '@backend/modules/telegram/telegram.constants'
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  HttpError,
  ServiceUnavailableError,
  UnauthorizedError,
} from '@backend/utils/errors'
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
  return [
    serializeCookie(TELEGRAM_OIDC_STATE_COOKIE, state, options(ttl)),
    serializeCookie(TELEGRAM_OIDC_VERIFIER_COOKIE, codeVerifier, options(ttl)),
    linking
      ? serializeCookie(TELEGRAM_OIDC_LINKING_COOKIE, '1', options(ttl, false))
      : clearCookie(TELEGRAM_OIDC_LINKING_COOKIE, { secure: production, sameSite: 'lax' }),
  ]
}

function telegramClearCookies(production: boolean): string[] {
  return clearCookies(
    [TELEGRAM_OIDC_STATE_COOKIE, TELEGRAM_OIDC_VERIFIER_COOKIE, TELEGRAM_OIDC_LINKING_COOKIE],
    production,
  )
}

function mapTelegramErrorCode(error: unknown, queryError: string): string {
  if (queryError.includes('access_denied')) return 'access_denied'
  if (error instanceof ForbiddenError) return 'admin_merge_forbidden'
  if (error instanceof ConflictError) return 'already_linked'
  if (error instanceof ServiceUnavailableError) return 'service_unavailable'
  return 'auth_failed'
}

export function telegramOAuthRoutes(
  { oauth, auth, config }: Pick<OAuthRouteDeps, 'oauth' | 'auth' | 'config'>,
  { cookieOptions, addCookies, setToken, limit, redirect }: OAuthRouteHelpers,
) {
  return (
    new Elysia({ name: 'auth-oauth-telegram' })
      // Хук уровня плагина: при отказе пользователя `code` не приходит — подставляем пустые значения.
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
        { response: { 302: t.Void(), ...publicErrors() } },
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
              const previousMergeToken = readCookie(cookie, ACCOUNT_MERGE_COOKIE)
              const outcome = await oauth.linkTelegram(user.id, profile, previousMergeToken)
              if (outcome.status === 'merge_required') {
                addCookies(ctx.set, [
                  serializeAccountMergeCookie(outcome.mergeToken, config.production),
                ])
                return redirect(`${config.telegramCallbackUrl}?mode=merge`)
              }

              return redirect(`${config.telegramCallbackUrl}?mode=link`)
            }

            const token = await oauth.loginTelegram(profile)
            setToken(ctx.set, token)

            return redirect(`${config.telegramCallbackUrl}?mode=login`)
          } catch (error) {
            const isClientError = error instanceof HttpError && error.statusCode < 500
            if (isClientError) {
              logger.warn(`Telegram OIDC ${mode} failed: ${error.message}`)
            } else {
              logger.error(`Telegram OIDC ${mode} failed`, error)
            }
            const errorCode = mapTelegramErrorCode(error, query.error)
            const params = new URLSearchParams({ mode, error: errorCode })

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
      .post(
        '/auth/telegram/webapp',
        async (ctx) => {
          await limit(ctx, RATE_LIMITS.telegramWebApp)

          const profile = oauth.verifyTelegramWebApp(ctx.body.initData)
          if (!profile) throw new UnauthorizedError('Не удалось подтвердить вход через Telegram')

          const token = await oauth.loginTelegram(profile)
          setToken(ctx.set, token, { crossSite: true })

          return { success: true as const }
        },
        {
          body: TelegramWebAppAuthDto,
          response: { 200: SuccessResponseDTO, ...standardErrors() },
        },
      )
  )
}

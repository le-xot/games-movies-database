import crypto from 'node:crypto'
import { Elysia, t } from 'elysia'
import { authModels, readCookie, requireAuthenticated } from '@backend/gateway/auth'
import {
  createOAuthRouteHelpers,
  OAUTH_COOKIE_TTL_SECONDS,
  oauthModels,
  type OAuthConfig,
  type OAuthPort,
  type OAuthRouteDeps,
  type TelegramProfile,
} from '@backend/gateway/auth-oauth-helpers'
import { telegramOAuthRoutes } from '@backend/gateway/auth-oauth-telegram'
import { serializeCookie } from '@backend/gateway/cookies'
import { apiErrorModels, standardErrors } from '@backend/gateway/errors'
import { commonModels } from '@backend/gateway/models'
import { BadRequestError, NotFoundError } from '@backend/utils/errors'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

export { oauthModels, type OAuthConfig, type OAuthPort, type OAuthRouteDeps, type TelegramProfile }

function createPkcePair(): { verifier: string; challenge: string; state: string } {
  const verifier = crypto.randomBytes(32).toString('base64url')
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url')
  const state = crypto.randomBytes(16).toString('hex')
  return { verifier, challenge, state }
}

export function oauthRoutes({ oauth, auth, rateLimit, config }: OAuthRouteDeps) {
  const helpers = createOAuthRouteHelpers(rateLimit, config.production)
  const { cookieOptions, addCookies, setToken, verifyState, limit, redirect } = helpers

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

  return new Elysia({ name: 'auth-oauth' })
    .model({ ...apiErrorModels, ...authModels, ...oauthModels, ...commonModels })
    .get(
      '/auth/twitch',
      async (ctx) => {
        await limit(ctx)
        const state = crypto.randomBytes(16).toString('hex')
        addCookies(ctx.set, [
          serializeCookie('twitch_state', state, cookieOptions(OAUTH_COOKIE_TTL_SECONDS)),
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
        const { verifier, challenge, state } = createPkcePair()

        addCookies(ctx.set, [
          serializeCookie('kick_code_verifier', verifier, cookieOptions(OAUTH_COOKIE_TTL_SECONDS)),
          serializeCookie('kick_state', state, cookieOptions(OAUTH_COOKIE_TTL_SECONDS)),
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
        const { verifier, challenge, state } = createPkcePair()

        addCookies(ctx.set, [
          serializeCookie('kick_code_verifier', verifier, cookieOptions(OAUTH_COOKIE_TTL_SECONDS)),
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
    .use(telegramOAuthRoutes({ oauth, auth, config }, helpers))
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
}

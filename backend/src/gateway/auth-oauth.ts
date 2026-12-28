import crypto from 'node:crypto'
import { Elysia, t } from 'elysia'
import { readCookie, requireAuthenticated } from '@backend/gateway/auth'
import {
  CallbackDto,
  clearCookies,
  createOAuthRouteHelpers,
  LinkAccountResponseDTO,
  OAUTH_COOKIE_TTL_SECONDS,
  type OAuthConfig,
  type OAuthPort,
  type OAuthRouteDeps,
  type TelegramProfile,
} from '@backend/gateway/auth-oauth-helpers'
import { telegramOAuthRoutes } from '@backend/gateway/auth-oauth-telegram'
import {
  ACCOUNT_MERGE_COOKIE,
  clearCookie,
  serializeAccountMergeCookie,
  serializeCookie,
} from '@backend/gateway/cookies'
import { publicErrors, standardErrors } from '@backend/gateway/errors'
import { SuccessResponseDTO } from '@backend/gateway/models'
import { BadRequestError, NotFoundError, ServiceUnavailableError } from '@backend/utils/errors'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

export { type OAuthConfig, type OAuthPort, type OAuthRouteDeps, type TelegramProfile }

function createPkcePair(): { verifier: string; challenge: string; state: string } {
  const verifier = crypto.randomBytes(32).toString('base64url')
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url')
  const state = crypto.randomBytes(16).toString('hex')
  return { verifier, challenge, state }
}

export function oauthRoutes({ oauth, auth, rateLimit, config }: OAuthRouteDeps) {
  const helpers = createOAuthRouteHelpers(rateLimit, config.production)
  const { cookieOptions, addCookies, setToken, verifyState, limit, redirect } = helpers

  const respondLinkOutcome = (
    set: { status?: number | string; headers: Record<string, unknown> },
    outcome: { status: 'linked' } | { status: 'merge_required'; mergeToken: string },
  ) => {
    set.status = 200
    if (outcome.status === 'merge_required') {
      addCookies(set, [serializeAccountMergeCookie(outcome.mergeToken, config.production)])
      return { success: true, mergeRequired: true }
    }
    return { success: true, mergeRequired: false }
  }

  const verifyPkceCallback = (
    ctx: { request: Request; set: { headers: Record<string, unknown> }; body: { state: string } },
    prefix: 'kick' | 'github',
  ): string => {
    const cookie = ctx.request.headers.get('cookie')
    const stateCookie = `${prefix}_state`
    const verifierCookie = `${prefix}_code_verifier`
    const linkingCookie = `${prefix}_linking`
    const cookieNames = [stateCookie, verifierCookie, linkingCookie]
    const verifier = readCookie(cookie, verifierCookie)

    if (!verifier) {
      addCookies(ctx.set, clearCookies(cookieNames, config.production))
      throw new BadRequestError('Missing code verifier')
    }
    verifyState(ctx, cookieNames, readCookie(cookie, stateCookie), ctx.body.state)
    return verifier
  }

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

  return new Elysia({ name: 'auth-oauth' })
    .get(
      '/auth/twitch',
      async (ctx) => {
        await limit(ctx)
        const state = crypto.randomBytes(16).toString('hex')
        addCookies(ctx.set, [
          serializeCookie('twitch_state', state, cookieOptions(OAUTH_COOKIE_TTL_SECONDS)),
          clearCookie('twitch_linking', { secure: config.production, sameSite: 'lax' }),
        ])

        return redirect(twitchUrl(state))
      },
      { response: { 302: t.Void(), ...publicErrors() } },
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
        verifyState(
          ctx,
          ['twitch_state', 'twitch_linking'],
          readCookie(ctx.request.headers.get('cookie'), 'twitch_state'),
          ctx.body.state,
        )

        const token = await oauth.exchangeTwitch(ctx.body.code)
        setToken(ctx.set, token)
        ctx.set.status = 200

        return { success: true }
      },
      {
        body: CallbackDto,
        response: { 200: SuccessResponseDTO, ...standardErrors() },
      },
    )
    .post(
      '/auth/twitch/link',
      async (ctx) => {
        await limit(ctx)
        const user = await requireAuthenticated(auth, ctx.request)
        const cookie = ctx.request.headers.get('cookie')
        verifyState(
          ctx,
          ['twitch_state', 'twitch_linking'],
          readCookie(cookie, 'twitch_state'),
          ctx.body.state,
        )

        const previousMergeToken = readCookie(cookie, ACCOUNT_MERGE_COOKIE)
        const outcome = await oauth.linkTwitch(user.id, ctx.body.code, previousMergeToken)
        return respondLinkOutcome(ctx.set, outcome)
      },
      {
        body: CallbackDto,
        response: { 200: LinkAccountResponseDTO, ...standardErrors() },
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
          clearCookie('kick_linking', { secure: config.production, sameSite: 'lax' }),
        ])

        return redirect(kickUrl(state, challenge))
      },
      { response: { 302: t.Void(), ...publicErrors() } },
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
        const verifier = verifyPkceCallback(ctx, 'kick')

        const token = await oauth.exchangeKick(ctx.body.code, verifier)
        setToken(ctx.set, token)
        ctx.set.status = 200

        return { success: true }
      },
      {
        body: CallbackDto,
        response: { 200: SuccessResponseDTO, ...standardErrors() },
      },
    )
    .post(
      '/auth/kick/link',
      async (ctx) => {
        await limit(ctx)
        const user = await requireAuthenticated(auth, ctx.request)
        const verifier = verifyPkceCallback(ctx, 'kick')
        const previousMergeToken = readCookie(
          ctx.request.headers.get('cookie'),
          ACCOUNT_MERGE_COOKIE,
        )

        const outcome = await oauth.linkKick(user.id, ctx.body.code, verifier, previousMergeToken)
        return respondLinkOutcome(ctx.set, outcome)
      },
      {
        body: CallbackDto,
        response: { 200: LinkAccountResponseDTO, ...standardErrors() },
      },
    )
    .get(
      '/auth/github',
      async (ctx) => {
        await limit(ctx)
        const { verifier, challenge, state } = createPkcePair()
        const targetUrl = githubUrl(state, challenge)

        addCookies(ctx.set, [
          serializeCookie(
            'github_code_verifier',
            verifier,
            cookieOptions(OAUTH_COOKIE_TTL_SECONDS),
          ),
          serializeCookie('github_state', state, cookieOptions(OAUTH_COOKIE_TTL_SECONDS)),
          clearCookie('github_linking', { secure: config.production, sameSite: 'lax' }),
        ])

        return redirect(targetUrl)
      },
      { response: { 302: t.Void(), ...publicErrors() } },
    )
    .get(
      '/auth/github/link',
      async (ctx) => {
        await limit(ctx)
        await requireAuthenticated(auth, ctx.request)
        const { verifier, challenge, state } = createPkcePair()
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
        const verifier = verifyPkceCallback(ctx, 'github')

        const token = await oauth.exchangeGitHub(ctx.body.code, verifier)
        setToken(ctx.set, token)
        ctx.set.status = 200

        return { success: true }
      },
      {
        body: CallbackDto,
        response: { 200: SuccessResponseDTO, ...standardErrors() },
      },
    )
    .post(
      '/auth/github/link',
      async (ctx) => {
        await limit(ctx)
        const user = await requireAuthenticated(auth, ctx.request)
        const verifier = verifyPkceCallback(ctx, 'github')
        const previousMergeToken = readCookie(
          ctx.request.headers.get('cookie'),
          ACCOUNT_MERGE_COOKIE,
        )

        const outcome = await oauth.linkGitHub(user.id, ctx.body.code, verifier, previousMergeToken)
        return respondLinkOutcome(ctx.set, outcome)
      },
      {
        body: CallbackDto,
        response: { 200: LinkAccountResponseDTO, ...standardErrors() },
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
        response: { 200: SuccessResponseDTO, ...standardErrors() },
      },
    )
}

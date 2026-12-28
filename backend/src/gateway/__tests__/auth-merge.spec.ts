import { describe, expect, it, mock } from 'bun:test'
import { AccountPlatform } from '@gmdb/contract'
import { createTestGateway } from '@backend/__tests__/helpers/gateway-stub'
import { ACCOUNT_MERGE_COOKIE } from '@backend/gateway/cookies'
import { BadRequestError, ForbiddenError } from '@backend/utils/errors'
import type { GatewayUser } from '@backend/gateway/auth'
import type { AuthMergePort, PendingAccountMerge } from '@backend/gateway/auth-merge'

const USER: GatewayUser = {
  id: 'user-a',
  login: 'alice',
  role: 'USER',
  profileImageUrl: '/api/avatar/user-a',
  color: '#000000',
  hasCustomAvatar: false,
  avatarFrameId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
}

const OTHER_USER: GatewayUser = {
  ...USER,
  id: 'user-b',
  login: 'alice_gh',
}

const PENDING_MERGE: PendingAccountMerge = {
  triggerPlatform: AccountPlatform.GITHUB,
  expiresAt: '2026-12-28T18:30:00.000Z',
  current: {
    id: 'user-a',
    login: 'alice',
    profileImageUrl: '/api/avatar/user-a',
    avatarFrameId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    accounts: [{ platform: AccountPlatform.TELEGRAM, platformLogin: 'alice_tg' }],
    stats: {
      ratingsCount: 2,
      likesCount: 1,
      suggestionsCount: 0,
      wordleGamesCount: 3,
      cocktailBarCount: 2,
      hasTelegramNotifications: true,
      unlockedFramesCount: 1,
    },
  },
  other: {
    id: 'user-b',
    login: 'alice_gh',
    profileImageUrl: '/api/avatar/user-b',
    avatarFrameId: null,
    createdAt: '2026-02-01T00:00:00.000Z',
    accounts: [{ platform: AccountPlatform.GITHUB, platformLogin: 'alice-dev' }],
    stats: {
      ratingsCount: 1,
      likesCount: 0,
      suggestionsCount: 0,
      wordleGamesCount: 1,
      cocktailBarCount: 0,
      hasTelegramNotifications: false,
      unlockedFramesCount: 0,
    },
  },
  conflicts: {
    platforms: [],
    overlappingRatings: 0,
    overlappingLikes: 0,
    overlappingWordleGames: 0,
    bothHaveTelegramNotifications: false,
  },
}

const MERGE_RESULT = {
  accountsMoved: 1,
  accountsDropped: 0,
  likesMoved: 0,
  likesDropped: 0,
  ratingsMoved: 1,
  ratingsDropped: 0,
  suggestionsMoved: 0,
  wordleGamesMoved: 1,
  wordleGamesDropped: 0,
}

function build(options: { user?: GatewayUser | null; authMerge?: Partial<AuthMergePort> } = {}) {
  const authMerge: AuthMergePort = {
    getPending: mock(async () => PENDING_MERGE),
    cancelPending: mock(async () => {}),
    confirmMerge: mock(async () => ({
      user: OTHER_USER,
      result: MERGE_RESULT,
      sessionToken: 'fresh-jwt-for-user-b',
    })),
    ...options.authMerge,
  }
  const gateway = createTestGateway({
    auth: { resolve: async () => options.user ?? null },
    authMerge,
  })
  return { gateway, authMerge }
}

function request(path: string, init: RequestInit = {}, cookie = 'token=jwt') {
  const headers = new Headers(init.headers)
  if (cookie) headers.set('cookie', cookie)
  return new Request(`http://localhost${path}`, { ...init, headers })
}

describe('auth merge routes', () => {
  it('requires authentication on GET /auth/merge/pending', async () => {
    const response = await build().gateway.handle(request('/auth/merge/pending', {}, ''))
    expect(response.status).toBe(401)
  })

  it('returns { pending: null } without calling port when merge cookie is absent', async () => {
    const { gateway, authMerge } = build({ user: USER })

    const response = await gateway.handle(request('/auth/merge/pending'))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ pending: null })
    expect(authMerge.getPending).not.toHaveBeenCalled()
  })

  it('returns pending preview when merge cookie is valid', async () => {
    const { gateway, authMerge } = build({ user: USER })

    const response = await gateway.handle(
      request('/auth/merge/pending', {}, `token=jwt; ${ACCOUNT_MERGE_COOKIE}=ticket-1`),
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ pending: PENDING_MERGE })
    expect(authMerge.getPending).toHaveBeenCalledWith(USER.id, 'ticket-1')
  })

  it('clears stale merge cookie when pending ticket has expired', async () => {
    const { gateway } = build({
      user: USER,
      authMerge: { getPending: mock(async () => null) },
    })

    const response = await gateway.handle(
      request('/auth/merge/pending', {}, `token=jwt; ${ACCOUNT_MERGE_COOKIE}=expired`),
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ pending: null })
    expect(response.headers.getSetCookie().join(';')).toContain(`${ACCOUNT_MERGE_COOKIE}=;`)
  })

  it('confirms merge, issues a fresh session cookie, and clears the merge cookie', async () => {
    const { gateway, authMerge } = build({ user: USER })

    const response = await gateway.handle(
      request(
        '/auth/merge/confirm',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ targetUserId: 'user-b' }),
        },
        `token=jwt; ${ACCOUNT_MERGE_COOKIE}=ticket-1`,
      ),
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ user: OTHER_USER, result: MERGE_RESULT })
    expect(authMerge.confirmMerge).toHaveBeenCalledWith(USER.id, 'ticket-1', 'user-b')
    const setCookie = response.headers.getSetCookie().join(';')
    expect(setCookie).toContain('token=fresh-jwt-for-user-b')
    expect(setCookie).toContain(`${ACCOUNT_MERGE_COOKIE}=;`)
  })

  it('rejects confirm with 400 when merge cookie is missing', async () => {
    const { gateway, authMerge } = build({ user: USER })

    const response = await gateway.handle(
      request('/auth/merge/confirm', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ targetUserId: 'user-a' }),
      }),
    )

    expect(response.status).toBe(400)
    expect(authMerge.confirmMerge).not.toHaveBeenCalled()
  })

  it('clears merge cookie on 4xx errors during confirm', async () => {
    const { gateway } = build({
      user: USER,
      authMerge: {
        confirmMerge: mock(async () => {
          throw new ForbiddenError('Админ запрещён')
        }),
      },
    })

    const response = await gateway.handle(
      request(
        '/auth/merge/confirm',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ targetUserId: 'user-a' }),
        },
        `token=jwt; ${ACCOUNT_MERGE_COOKIE}=ticket-1`,
      ),
    )

    expect(response.status).toBe(403)
    expect(response.headers.getSetCookie().join(';')).toContain(`${ACCOUNT_MERGE_COOKIE}=;`)
  })

  it('cancels pending merge and clears the merge cookie on DELETE /auth/merge/pending', async () => {
    const { gateway, authMerge } = build({ user: USER })

    const response = await gateway.handle(
      request(
        '/auth/merge/pending',
        { method: 'DELETE' },
        `token=jwt; ${ACCOUNT_MERGE_COOKIE}=ticket-1`,
      ),
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ success: true })
    expect(authMerge.cancelPending).toHaveBeenCalledWith(USER.id, 'ticket-1')
    expect(response.headers.getSetCookie().join(';')).toContain(`${ACCOUNT_MERGE_COOKIE}=;`)
  })

  it('propagates BadRequestError when ticket was already consumed', async () => {
    const { gateway } = build({
      user: USER,
      authMerge: {
        confirmMerge: mock(async () => {
          throw new BadRequestError('Сессия объединения истекла')
        }),
      },
    })

    const response = await gateway.handle(
      request(
        '/auth/merge/confirm',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ targetUserId: 'user-a' }),
        },
        `token=jwt; ${ACCOUNT_MERGE_COOKIE}=used`,
      ),
    )

    expect(response.status).toBe(400)
  })
})

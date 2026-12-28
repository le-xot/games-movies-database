import { Elysia, t } from 'elysia'
import {
  type Authenticator,
  type GatewayUser,
  readCookie,
  requireAuthenticated,
  UserEntity,
} from '@backend/gateway/auth'
import {
  ACCOUNT_MERGE_COOKIE,
  clearAccountMergeCookie,
  serializeTokenCookie,
} from '@backend/gateway/cookies'
import { standardErrors } from '@backend/gateway/errors'
import {
  AccountPlatform as AccountPlatformSchema,
  SuccessResponseDTO,
} from '@backend/gateway/models'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { type MergeResult, MergeUsersResultEntity } from '@backend/gateway/users'
import { BadRequestError, HttpError } from '@backend/utils/errors'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

const MergeAccountLinkedItemEntity = t.Object({
  platform: AccountPlatformSchema,
  platformLogin: t.String(),
})

const MergeAccountStatsEntity = t.Object({
  ratingsCount: t.Number(),
  likesCount: t.Number(),
  suggestionsCount: t.Number(),
  wordleGamesCount: t.Number(),
  cocktailBarCount: t.Number(),
  hasTelegramNotifications: t.Boolean(),
  unlockedFramesCount: t.Number(),
})

const MergeAccountSummaryEntity = t.Object({
  id: t.String(),
  login: t.String(),
  profileImageUrl: t.String(),
  avatarFrameId: t.Nullable(t.String()),
  createdAt: t.String(),
  accounts: t.Array(MergeAccountLinkedItemEntity),
  stats: MergeAccountStatsEntity,
})

const PendingMergeConflictsEntity = t.Object({
  platforms: t.Array(AccountPlatformSchema),
  overlappingRatings: t.Number(),
  overlappingLikes: t.Number(),
  overlappingWordleGames: t.Number(),
  bothHaveTelegramNotifications: t.Boolean(),
})

const PendingMergeEntity = t.Object({
  triggerPlatform: AccountPlatformSchema,
  expiresAt: t.String(),
  current: MergeAccountSummaryEntity,
  other: MergeAccountSummaryEntity,
  conflicts: PendingMergeConflictsEntity,
})

const PendingMergeResponseEntity = t.Object({
  pending: t.Nullable(PendingMergeEntity),
})

const ConfirmSelfMergeDto = t.Object({
  targetUserId: t.String({ minLength: 1 }),
})

const ConfirmSelfMergeResponseEntity = t.Object({
  user: UserEntity,
  result: MergeUsersResultEntity,
})

export type MergeAccountSummary = typeof MergeAccountSummaryEntity.static
export type PendingAccountMerge = typeof PendingMergeEntity.static
export type ConfirmSelfMergeResult = typeof ConfirmSelfMergeResponseEntity.static

export interface ConfirmedSelfMerge {
  user: GatewayUser
  result: MergeResult
  sessionToken: string
}

export interface AuthMergePort {
  getPending(userId: string, token: string): Promise<PendingAccountMerge | null>
  cancelPending(userId: string, token: string): Promise<void>
  confirmMerge(userId: string, token: string, targetUserId: string): Promise<ConfirmedSelfMerge>
}

export interface AuthMergeRouteDeps {
  authMerge: AuthMergePort
  auth: Authenticator
  rateLimit: RateLimiter
  production?: boolean
}

export function authMergeRoutes({
  authMerge,
  auth,
  rateLimit,
  production = false,
}: AuthMergeRouteDeps) {
  const limit = rateLimitGuard(rateLimit)

  return new Elysia({ name: 'auth-merge' })
    .get(
      '/auth/merge/pending',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        const user = await requireAuthenticated(auth, ctx.request)
        const token = readCookie(ctx.request.headers.get('cookie'), ACCOUNT_MERGE_COOKIE)
        if (!token) {
          return { pending: null }
        }

        const pending = await authMerge.getPending(user.id, token)
        if (!pending) {
          ctx.set.headers['set-cookie'] = clearAccountMergeCookie(production)
          return { pending: null }
        }

        return { pending }
      },
      {
        response: {
          200: PendingMergeResponseEntity,
          ...standardErrors(),
        },
      },
    )
    .post(
      '/auth/merge/confirm',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.auth)
        const user = await requireAuthenticated(auth, ctx.request)
        const token = readCookie(ctx.request.headers.get('cookie'), ACCOUNT_MERGE_COOKIE)
        if (!token) {
          throw new BadRequestError('Сессия объединения не найдена или истекла')
        }

        try {
          const confirmed = await authMerge.confirmMerge(user.id, token, ctx.body.targetUserId)
          ctx.set.headers['set-cookie'] = [
            serializeTokenCookie(confirmed.sessionToken, { production }),
            clearAccountMergeCookie(production),
          ]

          return {
            user: confirmed.user,
            result: confirmed.result,
          }
        } catch (error) {
          if (error instanceof HttpError && error.statusCode < 500) {
            ctx.set.headers['set-cookie'] = clearAccountMergeCookie(production)
          }
          throw error
        }
      },
      {
        body: ConfirmSelfMergeDto,
        response: {
          200: ConfirmSelfMergeResponseEntity,
          ...standardErrors(),
        },
      },
    )
    .delete(
      '/auth/merge/pending',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        const user = await requireAuthenticated(auth, ctx.request)
        const token = readCookie(ctx.request.headers.get('cookie'), ACCOUNT_MERGE_COOKIE)
        if (token) {
          await authMerge.cancelPending(user.id, token)
        }
        ctx.set.headers['set-cookie'] = clearAccountMergeCookie(production)

        return { success: true }
      },
      {
        response: {
          200: SuccessResponseDTO,
          ...standardErrors(),
        },
      },
    )
}

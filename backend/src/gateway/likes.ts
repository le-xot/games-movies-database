import { UserRole } from '@gmdb/contract'
import { Elysia, t } from 'elysia'
import { authModels, type Authenticator, requireAuthenticated } from '@backend/gateway/auth'
import { standardErrors, apiErrorModels } from '@backend/gateway/errors'
import { PG_INT_ID } from '@backend/gateway/models'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

const { UserEntity } = authModels

export const LikeEntity = t.Object({
  id: t.String(),
  userId: t.String(),
  recordId: t.Number(),
  user: t.Optional(t.Nullable(UserEntity)),
  createdAt: t.String(),
})

export const likeModels = {
  LikeCreateDTO: t.Object({
    recordId: PG_INT_ID,
  }),
  LikeEntity,
}

export type Like = typeof LikeEntity.static

/** Что гейтвею нужно от домена лайков. */
export interface LikesService {
  createLike(userId: string, recordId: number): Promise<Like>
  deleteLike(userId: string, recordId: number): Promise<void>
}

export interface LikeRouteDeps {
  likes: LikesService
  auth: Authenticator
  rateLimit: RateLimiter
}

const USER_ROLES = [UserRole.USER, UserRole.ADMIN] as const

export function likeRoutes({ likes, auth, rateLimit }: LikeRouteDeps) {
  const limit = rateLimitGuard(rateLimit)

  return new Elysia({ name: 'likes' })
    .model({ ...apiErrorModels, ...authModels, ...likeModels })
    .post(
      '/likes',
      async ({ request, server, route, body }) => {
        await limit({ request, server, route }, RATE_LIMITS.like)

        const user = await requireAuthenticated(auth, request, USER_ROLES)

        return await likes.createLike(user.id, body.recordId)
      },
      {
        body: 'LikeCreateDTO',
        response: {
          200: 'LikeEntity' as const,
          ...standardErrors(),
        },
      },
    )
    .delete(
      '/likes/:recordId',
      async ({ request, server, route, params }) => {
        await limit({ request, server, route }, RATE_LIMITS.like)

        const user = await requireAuthenticated(auth, request, USER_ROLES)

        await likes.deleteLike(user.id, params.recordId)
      },
      {
        params: t.Object({ recordId: PG_INT_ID }),
        response: {
          200: t.Void(),
          ...standardErrors(),
        },
      },
    )
}

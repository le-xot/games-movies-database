import { UserRole, type RecordGrade } from '@gmdb/contract'
import { Elysia, t } from 'elysia'
import {
  requireAuthenticated,
  resolveUser,
  USER_ROLES,
  UserEntity,
  type Authenticator,
} from '@backend/gateway/auth'
import { publicErrors, standardErrors } from '@backend/gateway/errors'
import { PG_INT_ID, recordEnumModels } from '@backend/gateway/models'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { RecordEntity } from '@backend/gateway/records'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

const { RecordGrade: recordGradeSchema } = recordEnumModels

export const RatingEntity = t.Object({
  id: t.String(),
  userId: t.String(),
  recordId: t.Number(),
  grade: recordGradeSchema,
  user: t.Optional(t.Nullable(UserEntity)),
  createdAt: t.String(),
  updatedAt: t.String(),
})

export const UserRatedRecordEntity = t.Object({
  ...RecordEntity.properties,
  userGrade: recordGradeSchema,
  userLogin: t.String(),
})

export const FriendsMemberEntity = t.Object({
  userId: t.String(),
  login: t.String(),
  profileImageUrl: t.String(),
  avatarFrameId: t.Nullable(t.String()),
  counts: t.Record(t.String(), t.Number()),
  total: t.Number(),
})

const RatingUpsertDTO = t.Object({
  grade: recordGradeSchema,
})

const GetUserRatingsEntity = t.Object({
  items: t.Array(UserRatedRecordEntity),
  total: t.Number(),
})

const GetFriendsEntity = t.Object({
  members: t.Array(FriendsMemberEntity),
})

const RatingsQuerySchema = t.Object({
  grade: t.Optional(t.Array(recordGradeSchema)),
  page: t.Optional(t.Number({ minimum: 1, maximum: 10_000, multipleOf: 1 })),
  limit: t.Optional(t.Number({ minimum: 1, maximum: 100, multipleOf: 1 })),
})

export const ratingModels = {
  RatingUpsertDTO,
  RatingEntity,
  UserRatedRecordEntity,
  GetUserRatingsEntity,
  FriendsMemberEntity,
  GetFriendsEntity,
}

export type RatingsQuery = typeof RatingsQuerySchema.static
export type Rating = typeof RatingEntity.static
export type RatedRecord = typeof UserRatedRecordEntity.static
export type RatingsPage = typeof GetUserRatingsEntity.static
export type Friends = typeof GetFriendsEntity.static
export type FriendMember = typeof FriendsMemberEntity.static

export interface RatingsService {
  rate(userId: string, recordId: number, grade: RecordGrade): Promise<Rating>
  unrate(userId: string, recordId: number): Promise<void>
  getMy(userId: string, query: RatingsQuery): Promise<RatingsPage>
  getUser(viewerId: string | undefined, userId: string, query: RatingsQuery): Promise<RatingsPage>
  getFriends(): Promise<Friends>
}

export interface RatingRouteDeps {
  ratings: RatingsService
  auth: Authenticator
  rateLimit: RateLimiter
}

const RATER_ROLES = [UserRole.USER] as const

export function ratingRoutes({ ratings, auth, rateLimit }: RatingRouteDeps) {
  const limit = rateLimitGuard(rateLimit)

  return new Elysia({ name: 'ratings' })
    .put(
      '/ratings/:recordId',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.like)
        const user = await requireAuthenticated(auth, ctx.request, RATER_ROLES)

        return await ratings.rate(user.id, ctx.params.recordId, ctx.body.grade)
      },
      {
        params: t.Object({ recordId: PG_INT_ID }),
        body: RatingUpsertDTO,
        response: {
          200: RatingEntity,
          ...standardErrors(),
        },
      },
    )
    .delete(
      '/ratings/:recordId',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.like)
        const user = await requireAuthenticated(auth, ctx.request, RATER_ROLES)

        await ratings.unrate(user.id, ctx.params.recordId)
      },
      {
        params: t.Object({ recordId: PG_INT_ID }),
        response: {
          200: t.Void(),
          ...standardErrors(),
        },
      },
    )
    .get(
      '/ratings/my',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)
        const user = await requireAuthenticated(auth, ctx.request, USER_ROLES)

        return await ratings.getMy(user.id, ctx.query)
      },
      {
        query: RatingsQuerySchema,
        response: {
          200: GetUserRatingsEntity,
          ...standardErrors(),
        },
      },
    )
    .get(
      '/ratings/users/:id',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)
        const viewer = await resolveUser(auth, ctx.request)

        return await ratings.getUser(viewer?.id, ctx.params.id, ctx.query)
      },
      {
        params: t.Object({ id: t.String() }),
        query: RatingsQuerySchema,
        response: {
          200: GetUserRatingsEntity,
          ...publicErrors(),
        },
      },
    )
    .get(
      '/ratings/friends',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)

        return await ratings.getFriends()
      },
      {
        response: {
          200: GetFriendsEntity,
          ...publicErrors(),
        },
      },
    )
}

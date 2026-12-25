import { RecordDirection, RecordOrderBy } from '@gmdb/contract'
import { Elysia, t } from 'elysia'
import {
  ADMIN_ROLES,
  resolveUser,
  requireAuthenticated,
  UserEntity,
  type Authenticator,
} from '@backend/gateway/auth'
import { publicErrors, standardErrors } from '@backend/gateway/errors'
import { LikeEntity } from '@backend/gateway/likes'
import { HTTP_URL_PATTERN, PG_INT_ID, recordEnumModels } from '@backend/gateway/models'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

const {
  RecordGenre: recordGenreSchema,
  RecordGrade: recordGradeSchema,
  RecordStatus: recordStatusSchema,
  RecordType: recordTypeSchema,
} = recordEnumModels

export const SuggestionOwnershipEntity = t.Object({
  id: t.Number(),
  recordId: t.Number(),
  userId: t.String(),
  user: t.Optional(t.Nullable(UserEntity)),
  createdAt: t.String(),
})

export const RecordEntity = t.Object({
  id: t.Number(),
  title: t.String(),
  link: t.String(),
  posterUrl: t.String(),
  status: t.Nullable(recordStatusSchema),
  type: t.Nullable(recordTypeSchema),
  genre: t.Nullable(recordGenreSchema),
  grade: t.Nullable(recordGradeSchema),
  friendsCounts: t.Optional(t.Nullable(t.Record(t.String(), t.Number()))),
  friendsTotal: t.Optional(t.Nullable(t.Number())),
  friendsTop: t.Optional(t.Nullable(recordGradeSchema)),
  myGrade: t.Optional(t.Nullable(recordGradeSchema)),
  episode: t.Nullable(t.String()),
  extra: t.Optional(t.Nullable(t.Object({}, { additionalProperties: true }))),
  likes: t.Optional(t.Nullable(t.Array(LikeEntity))),
  suggestionOwnership: t.Optional(t.Nullable(SuggestionOwnershipEntity)),
  createdAt: t.String(),
})

const GetAllRecordsDTO = t.Object({
  records: t.Array(RecordEntity),
  total: t.Number(),
})

const RecordCreateFromLinkDTO = t.Object({
  link: t.String({ pattern: HTTP_URL_PATTERN }),
  status: t.Optional(recordStatusSchema),
  type: t.Optional(recordTypeSchema),
})

const RecordUpdateDTO = t.Object({
  status: t.Optional(recordStatusSchema),
  grade: t.Optional(t.Nullable(recordGradeSchema)),
  episode: t.Optional(t.String()),
  type: t.Optional(recordTypeSchema),
})

const RecordUpdatePosterDTO = t.Object({
  url: t.String({ pattern: HTTP_URL_PATTERN }),
})

const RecordsQuerySchema = t.Object({
  status: t.Optional(t.Array(recordStatusSchema)),
  type: t.Optional(recordTypeSchema),
  genre: t.Optional(recordGenreSchema),
  grade: t.Optional(t.Array(recordGradeSchema)),
  search: t.Optional(t.String({ maxLength: 200 })),
  page: t.Optional(t.Number({ minimum: 1, maximum: 10_000, multipleOf: 1 })),
  limit: t.Optional(t.Number({ minimum: 1, maximum: 100, multipleOf: 1 })),
  orderBy: t.Optional(t.Enum(RecordOrderBy)),
  direction: t.Optional(t.Enum(RecordDirection)),
})

export const recordModels = {
  SuggestionOwnershipEntity,
  RecordEntity,
  GetAllRecordsDTO,
  RecordCreateFromLinkDTO,
  RecordUpdateDTO,
  RecordUpdatePosterDTO,
}

export type RecordCreateInput = typeof RecordCreateFromLinkDTO.static
export type RecordUpdateInput = typeof RecordUpdateDTO.static
export type RecordsQuery = typeof RecordsQuerySchema.static & {
  viewerId?: string | undefined
}
export type GatewayRecord = typeof RecordEntity.static
export type GatewayOwnership = typeof SuggestionOwnershipEntity.static
export type RecordsPage = typeof GetAllRecordsDTO.static

export interface RecordsService {
  createFromLink(data: RecordCreateInput): Promise<GatewayRecord>
  findById(id: number, viewerId: string | undefined): Promise<GatewayRecord>
  patch(id: number, data: RecordUpdateInput): Promise<GatewayRecord>
  updatePoster(id: number, url: string): Promise<GatewayRecord>
  remove(id: number): Promise<void>
  getAll(query: RecordsQuery): Promise<RecordsPage>
}

export interface RecordRouteDeps {
  records: RecordsService
  auth: Authenticator
  rateLimit: RateLimiter
}

export function recordRoutes({ records, auth, rateLimit }: RecordRouteDeps) {
  const limit = rateLimitGuard(rateLimit)

  return new Elysia({ name: 'records' })
    .post(
      '/records/link',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAuthenticated(auth, ctx.request, ADMIN_ROLES)
        ctx.set.status = 201

        return await records.createFromLink(ctx.body)
      },
      {
        body: RecordCreateFromLinkDTO,
        response: {
          201: RecordEntity,
          ...standardErrors(),
        },
      },
    )
    .get(
      '/records',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)
        const viewer = await resolveUser(auth, ctx.request)

        return await records.getAll({
          ...ctx.query,
          viewerId: viewer?.id,
        })
      },
      {
        query: RecordsQuerySchema,
        response: {
          200: GetAllRecordsDTO,
          ...publicErrors(),
        },
      },
    )
    .get(
      '/records/:id',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)
        const user = await requireAuthenticated(auth, ctx.request, ADMIN_ROLES)

        return await records.findById(ctx.params.id, user.id)
      },
      {
        params: t.Object({ id: PG_INT_ID }),
        response: {
          200: RecordEntity,
          ...standardErrors(),
        },
      },
    )
    .patch(
      '/records/:id',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAuthenticated(auth, ctx.request, ADMIN_ROLES)

        return await records.patch(ctx.params.id, ctx.body)
      },
      {
        params: t.Object({ id: PG_INT_ID }),
        body: RecordUpdateDTO,
        response: {
          200: RecordEntity,
          ...standardErrors(),
        },
      },
    )
    .patch(
      '/records/:id/poster',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAuthenticated(auth, ctx.request, ADMIN_ROLES)

        return await records.updatePoster(ctx.params.id, ctx.body.url)
      },
      {
        params: t.Object({ id: PG_INT_ID }),
        body: RecordUpdatePosterDTO,
        response: {
          200: RecordEntity,
          ...standardErrors(),
        },
      },
    )
    .delete(
      '/records/:id',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAuthenticated(auth, ctx.request, ADMIN_ROLES)
        ctx.set.status = 204

        await records.remove(ctx.params.id)
      },
      {
        params: t.Object({ id: PG_INT_ID }),
        response: {
          204: t.Void(),
          ...standardErrors(),
        },
      },
    )
}

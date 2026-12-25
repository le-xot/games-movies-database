import { UserRole, type RecordGenre } from '@gmdb/contract'
import { Elysia, t } from 'elysia'
import { authModels, type Authenticator, requireAuthenticated } from '@backend/gateway/auth'
import { apiErrorModels, publicErrors, standardErrors } from '@backend/gateway/errors'
import { likeModels } from '@backend/gateway/likes'
import { PG_INT_ID, recordEnumModels } from '@backend/gateway/models'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { recordModels, type GatewayRecord } from '@backend/gateway/records'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

const { RecordGenre: recordGenreSchema } = recordEnumModels
const { RecordEntity } = recordModels

export const suggestionModels = {
  UserSuggestionDTO: t.Object({
    link: t.String({ minLength: 1, maxLength: 2048 }),
  }),
  UserSuggestionResponseDTO: t.Object({
    title: t.String(),
    genre: recordGenreSchema,
  }),
  SuggestionRuleEntity: t.Object({
    genre: recordGenreSchema,
    permission: t.Boolean(),
  }),
  UpdateSuggestionRuleDTO: t.Object({
    genre: recordGenreSchema,
    permission: t.Boolean(),
  }),
}

export type SuggestionResponse = { title: string; genre: RecordGenre }
export type SuggestionRule = typeof suggestionModels.SuggestionRuleEntity.static

export interface CreateSuggestionInput {
  link: string
}

/** Что гейтвею нужно от домена предложений. */
export interface SuggestionsService {
  list(): Promise<GatewayRecord[]>
  create(input: CreateSuggestionInput & { userId: string }): Promise<SuggestionResponse>
  remove(id: number, userId: string): Promise<void>
  getRules(): Promise<SuggestionRule[]>
  setRule(genre: RecordGenre, permission: boolean): Promise<SuggestionRule>
}

export interface SuggestionRouteDeps {
  suggestions: SuggestionsService
  auth: Authenticator
  rateLimit: RateLimiter
}

const USER_ROLES = [UserRole.USER, UserRole.ADMIN] as const
const ADMIN = [UserRole.ADMIN] as const

export function suggestionRoutes({ suggestions, auth, rateLimit }: SuggestionRouteDeps) {
  const limit = rateLimitGuard(rateLimit)

  return new Elysia({ name: 'suggestions' })
    .model({
      ...apiErrorModels,
      ...authModels,
      ...recordEnumModels,
      ...recordModels,
      ...likeModels,
      ...suggestionModels,
    })
    .get(
      '/suggestions',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)

        return await suggestions.list()
      },
      {
        response: {
          200: t.Array(RecordEntity),
          ...publicErrors(),
        },
      },
    )
    .get(
      '/suggestions/rules',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)

        return await suggestions.getRules()
      },
      {
        response: {
          200: t.Array(suggestionModels.SuggestionRuleEntity),
          ...publicErrors(),
        },
      },
    )
    .patch(
      '/suggestions/rules',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAuthenticated(auth, ctx.request, ADMIN)

        return await suggestions.setRule(ctx.body.genre, ctx.body.permission)
      },
      {
        body: 'UpdateSuggestionRuleDTO' as const,
        response: {
          200: 'SuggestionRuleEntity' as const,
          ...standardErrors(),
        },
      },
    )
    .post(
      '/suggestions',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.suggestion)
        const user = await requireAuthenticated(auth, ctx.request, USER_ROLES)

        return await suggestions.create({
          link: ctx.body.link,
          userId: user.id,
        })
      },
      {
        body: 'UserSuggestionDTO' as const,
        response: {
          200: 'UserSuggestionResponseDTO' as const,
          ...standardErrors(),
        },
      },
    )
    .delete(
      '/suggestions/:id',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        const user = await requireAuthenticated(auth, ctx.request)

        await suggestions.remove(ctx.params.id, user.id)
      },
      {
        params: t.Object({ id: PG_INT_ID }),
        response: {
          200: t.Void(),
          ...standardErrors(),
        },
      },
    )
}

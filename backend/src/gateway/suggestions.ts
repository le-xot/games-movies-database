import { type RecordGenre } from '@gmdb/contract'
import { Elysia, t } from 'elysia'
import {
  ADMIN_ROLES,
  requireAuthenticated,
  USER_ROLES,
  type Authenticator,
} from '@backend/gateway/auth'
import { publicErrors, standardErrors } from '@backend/gateway/errors'
import { PG_INT_ID, recordEnumModels } from '@backend/gateway/models'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { RecordEntity, type GatewayRecord } from '@backend/gateway/records'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

const { RecordGenre: recordGenreSchema } = recordEnumModels

export const UserSuggestionDTO = t.Object({
  link: t.String({ minLength: 1, maxLength: 2048 }),
})

export const UserSuggestionResponseDTO = t.Object({
  title: t.String(),
  genre: recordGenreSchema,
})

const SuggestionRuleEntity = t.Object({
  genre: recordGenreSchema,
  permission: t.Boolean(),
})

const UpdateSuggestionRuleDTO = t.Object({
  genre: recordGenreSchema,
  permission: t.Boolean(),
})

export const suggestionModels = {
  UserSuggestionDTO,
  UserSuggestionResponseDTO,
  SuggestionRuleEntity,
  UpdateSuggestionRuleDTO,
}

export type SuggestionResponse = typeof UserSuggestionResponseDTO.static
export type SuggestionRule = typeof SuggestionRuleEntity.static
export type CreateSuggestionInput = typeof UserSuggestionDTO.static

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

export function suggestionRoutes({ suggestions, auth, rateLimit }: SuggestionRouteDeps) {
  const limit = rateLimitGuard(rateLimit)

  return new Elysia({ name: 'suggestions' })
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
          200: t.Array(SuggestionRuleEntity),
          ...publicErrors(),
        },
      },
    )
    .patch(
      '/suggestions/rules',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAuthenticated(auth, ctx.request, ADMIN_ROLES)

        return await suggestions.setRule(ctx.body.genre, ctx.body.permission)
      },
      {
        body: UpdateSuggestionRuleDTO,
        response: {
          200: SuggestionRuleEntity,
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
        body: UserSuggestionDTO,
        response: {
          200: UserSuggestionResponseDTO,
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

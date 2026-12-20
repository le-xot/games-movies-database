import { UserRole, type RecordGenre } from '@gmdb/contract'
import { Elysia, t } from 'elysia'
import { authModels, type Authenticator, requireAuthenticated } from '@backend/gateway/auth'
import { standardErrors, apiErrorModels } from '@backend/gateway/errors'
import { likeModels } from '@backend/gateway/likes'
import { HTTP_URL_PATTERN, PG_INT_ID, recordEnumModels } from '@backend/gateway/models'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { recordModels, type GatewayRecord } from '@backend/gateway/records'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

const { RecordGenre: recordGenreSchema } = recordEnumModels
const { RecordEntity } = recordModels

export const suggestionModels = {
  UserSuggestionDTO: t.Object({
    link: t.String({ pattern: HTTP_URL_PATTERN, maxLength: 2048 }),
  }),
  UserSuggestionResponseDTO: t.Object({
    title: t.String(),
    genre: recordGenreSchema,
  }),
}

export type SuggestionResponse = { title: string; genre: RecordGenre }

export interface CreateSuggestionInput {
  link: string
}

/** Что гейтвею нужно от домена предложений. */
export interface SuggestionsService {
  list(): Promise<GatewayRecord[]>
  create(input: CreateSuggestionInput & { userId: string }): Promise<SuggestionResponse>
  remove(id: number, userId: string): Promise<void>
}

export interface SuggestionRouteDeps {
  suggestions: SuggestionsService
  auth: Authenticator
  rateLimit: RateLimiter
}

const USER_ROLES = [UserRole.USER, UserRole.ADMIN] as const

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

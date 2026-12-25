import { Elysia, t } from 'elysia'
import { standardErrors } from '@backend/gateway/errors'
import { HTTP_URL_PATTERN } from '@backend/gateway/models'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { UserSuggestionResponseDTO, type SuggestionResponse } from '@backend/gateway/suggestions'
import { UnauthorizedError } from '@backend/utils/errors'
import { RATE_LIMITS } from '@backend/utils/rate-limits'
import { secretsMatch } from '@backend/utils/secrets'

const SuggestionCreateByTwirDTO = t.Object({
  userId: t.String(),
  link: t.String({ pattern: HTTP_URL_PATTERN }),
})

export const twirModels = {
  SuggestionCreateByTwirDTO,
}

export type TwirInput = typeof SuggestionCreateByTwirDTO.static

export interface TwirService {
  createSuggestion(input: TwirInput): Promise<SuggestionResponse>
}

export interface TwirRouteDeps {
  twir: TwirService
  rateLimit: RateLimiter
  apiKey: string | undefined
}

export function twirRoutes({ twir, rateLimit, apiKey }: TwirRouteDeps) {
  const limit = rateLimitGuard(rateLimit)

  return new Elysia({ name: 'twir' }).post(
    '/twir/suggestion',
    async (ctx) => {
      await limit(ctx, RATE_LIMITS.twir)

      if (!secretsMatch(ctx.request.headers.get('x-api-key'), apiKey)) {
        throw new UnauthorizedError()
      }

      return await twir.createSuggestion(ctx.body)
    },
    {
      body: SuggestionCreateByTwirDTO,
      response: {
        200: UserSuggestionResponseDTO,
        ...standardErrors(),
      },
    },
  )
}

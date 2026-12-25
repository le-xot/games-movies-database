import { Elysia } from 'elysia'
import { type Authenticator, requireAuthenticated, UserEntity } from '@backend/gateway/auth'
import { standardErrors } from '@backend/gateway/errors'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

export interface MeRouteDeps {
  auth: Authenticator
  rateLimit: RateLimiter
}

/**
 * `GET /auth/me` — самый нагруженный эндпоинт: с него начинается загрузка
 * приложения. Порядок: лимит → auth.
 */
export function meRoutes({ auth, rateLimit }: MeRouteDeps) {
  const limit = rateLimitGuard(rateLimit)

  return new Elysia({ name: 'me' }).get(
    '/auth/me',
    async ({ request, server, route }) => {
      await limit({ request, server, route }, RATE_LIMITS.public)

      return await requireAuthenticated(auth, request)
    },
    {
      response: {
        200: UserEntity,
        ...standardErrors(),
      },
    },
  )
}

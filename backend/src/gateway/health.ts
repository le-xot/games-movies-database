import { Elysia, t } from 'elysia'
import { ApiErrorModel, publicErrors } from '@backend/gateway/errors'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { ServiceUnavailableError } from '@backend/utils/errors'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

export interface HealthPort {
  isReady(): Promise<boolean>
}

const HealthResponseDTO = t.Object({
  status: t.String(),
})

export const healthModels = {
  HealthResponseDTO,
}

export function healthRoutes({
  health,
  rateLimit,
}: {
  health: HealthPort
  rateLimit: RateLimiter
}) {
  const limit = rateLimitGuard(rateLimit)

  return new Elysia({ name: 'health' })
    .get(
      '/health',
      async ({ request, server, route }) => {
        await limit({ request, server, route }, RATE_LIMITS.public)

        return { status: 'ok' }
      },
      {
        response: {
          200: HealthResponseDTO,
          ...publicErrors(),
        },
      },
    )
    .get('/health/live', () => ({ status: 'ok' }), {
      response: {
        200: HealthResponseDTO,
        ...publicErrors(),
      },
    })
    .get(
      '/health/ready',
      async () => {
        if (!(await health.isReady())) {
          throw new ServiceUnavailableError('Service is not ready')
        }

        return { status: 'ok' }
      },
      {
        response: {
          200: HealthResponseDTO,
          503: ApiErrorModel,
          ...publicErrors(),
        },
      },
    )
}

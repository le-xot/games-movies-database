import { Elysia, t } from 'elysia'
import { ADMIN_ROLES, type Authenticator, requireAuthenticated } from '@backend/gateway/auth'
import { standardErrors } from '@backend/gateway/errors'
import { accountEnumModels, PG_INT_ID } from '@backend/gateway/models'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

const { LimitType: limitTypeSchema } = accountEnumModels

const ChangeLimitDTO = t.Object({
  name: limitTypeSchema,
  quantity: PG_INT_ID,
})

const LimitEntity = t.Object({
  name: limitTypeSchema,
  quantity: t.Number(),
})

export const limitModels = {
  ChangeLimitDTO,
  LimitEntity,
}

export type ChangeLimitInput = typeof ChangeLimitDTO.static
export type Limit = typeof LimitEntity.static

export interface LimitsService {
  list(): Promise<Limit[]>
  change(input: ChangeLimitInput): Promise<Limit>
}

export interface LimitRouteDeps {
  limits: LimitsService
  auth: Authenticator
  rateLimit: RateLimiter
}

export function limitRoutes({ limits, auth, rateLimit }: LimitRouteDeps) {
  const limit = rateLimitGuard(rateLimit)

  return new Elysia({ name: 'limits' })
    .get(
      '/limits',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)
        await requireAuthenticated(auth, ctx.request, ADMIN_ROLES)

        return await limits.list()
      },
      {
        response: {
          200: t.Array(LimitEntity),
          ...standardErrors(),
        },
      },
    )
    .post(
      '/limits',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAuthenticated(auth, ctx.request, ADMIN_ROLES)

        return await limits.change(ctx.body)
      },
      {
        body: ChangeLimitDTO,
        response: {
          200: LimitEntity,
          ...standardErrors(),
        },
      },
    )
}

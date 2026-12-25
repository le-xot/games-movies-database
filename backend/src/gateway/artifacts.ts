import { Elysia, t } from 'elysia'
import { ADMIN_ROLES, type Authenticator, requireAuthenticated } from '@backend/gateway/auth'
import { standardErrors } from '@backend/gateway/errors'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { ARTIFACT_ID_REGEX, ARTIFACTS_MAX_LIMIT } from '@backend/modules/artifacts/artifacts.types'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

const ArtifactItemDto = t.Object({
  id: t.String(),
  url: t.String(),
  title: t.Nullable(t.String()),
  contentType: t.String(),
  sizeBytes: t.Nullable(t.Number()),
  etag: t.Nullable(t.String()),
  createdAt: t.Nullable(t.String()),
  updatedAt: t.Nullable(t.String()),
  expiresAt: t.Nullable(t.String()),
})

const ArtifactsListResponseDTO = t.Object({
  artifacts: t.Array(ArtifactItemDto),
  cursor: t.Nullable(t.String()),
  listComplete: t.Boolean(),
})

const ArtifactDeleteResponseDTO = t.Object({
  deleted: t.Boolean(),
  id: t.String(),
})

export const artifactModels = {
  ArtifactItemDto,
  ArtifactsListResponseDTO,
  ArtifactDeleteResponseDTO,
}

export type ArtifactItem = typeof ArtifactItemDto.static
export type ArtifactsListResponse = typeof ArtifactsListResponseDTO.static
export type ArtifactDeleteResult = typeof ArtifactDeleteResponseDTO.static

export interface ArtifactsPort {
  list(options?: { limit?: number; cursor?: string }): Promise<ArtifactsListResponse>
  remove(id: string): Promise<ArtifactDeleteResult>
}

export interface ArtifactsRouteDeps {
  artifacts: ArtifactsPort
  auth: Authenticator
  rateLimit: RateLimiter
}

export function artifactRoutes({ artifacts, auth, rateLimit }: ArtifactsRouteDeps) {
  const limit = rateLimitGuard(rateLimit)
  const requireAdmin = async (request: Request) =>
    await requireAuthenticated(auth, request, ADMIN_ROLES)

  return new Elysia({ name: 'artifacts' })
    .get(
      '/artifacts',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)
        await requireAdmin(ctx.request)

        const { limit: pageLimit, cursor } = ctx.query
        return await artifacts.list({
          ...(pageLimit !== undefined ? { limit: pageLimit } : {}),
          ...(cursor ? { cursor } : {}),
        })
      },
      {
        query: t.Object({
          limit: t.Optional(t.Number({ minimum: 1, maximum: ARTIFACTS_MAX_LIMIT, multipleOf: 1 })),
          cursor: t.Optional(t.String({ maxLength: 1024 })),
        }),
        response: {
          200: ArtifactsListResponseDTO,
          ...standardErrors(),
        },
      },
    )
    .delete(
      '/artifacts/:id',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAdmin(ctx.request)

        return await artifacts.remove(ctx.params.id)
      },
      {
        params: t.Object({
          id: t.String({ pattern: ARTIFACT_ID_REGEX.source }),
        }),
        response: {
          200: ArtifactDeleteResponseDTO,
          ...standardErrors(),
        },
      },
    )
}

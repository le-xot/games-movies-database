import { Elysia, t } from 'elysia'
import { ADMIN_ROLES, type Authenticator, requireAuthenticated } from '@backend/gateway/auth'
import { standardErrors } from '@backend/gateway/errors'
import { PG_INT_ID, recordEnumModels } from '@backend/gateway/models'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { RecordEntity, type GatewayRecord } from '@backend/gateway/records'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

const { RecordGrade: recordGradeSchema, RecordStatus: recordStatusSchema } = recordEnumModels

const SteamGameDto = t.Object({
  appid: t.Number(),
  name: t.String(),
  img_icon_url: t.String(),
  header_image: t.String(),
  playtime_forever: t.Number(),
})

const SteamImportGameDto = t.Object({
  appId: PG_INT_ID,
  status: recordStatusSchema,
  grade: t.Optional(t.Nullable(recordGradeSchema)),
})

const SteamImportFailureDto = t.Object({
  appId: t.Number(),
  reason: t.String(),
})

const SteamGamesResponseDTO = t.Object({
  games: t.Array(SteamGameDto),
  existingAppIds: t.Array(t.String()),
})

const SteamImportDTO = t.Object({
  games: t.Array(SteamImportGameDto, { maxItems: 100 }),
})

const SteamImportResultDTO = t.Object({
  created: t.Array(RecordEntity),
  failed: t.Array(SteamImportFailureDto),
})

export const steamModels = {
  SteamGameDto,
  SteamGamesResponseDTO,
  SteamImportGameDto,
  SteamImportDTO,
  SteamImportFailureDto,
  SteamImportResultDTO,
}

export type SteamGame = typeof SteamGameDto.static
export type SteamImportGame = typeof SteamImportGameDto.static
export type SteamGamesPage = typeof SteamGamesResponseDTO.static
export type SteamImportResult = {
  created: GatewayRecord[]
  failed: (typeof SteamImportFailureDto.static)[]
}

export interface SteamPort {
  getGames(): Promise<SteamGamesPage>
  importGames(games: SteamImportGame[], userId: string): Promise<SteamImportResult>
}

export interface SteamRouteDeps {
  steam: SteamPort
  auth: Authenticator
  rateLimit: RateLimiter
}

export function steamRoutes({ steam, auth, rateLimit }: SteamRouteDeps) {
  const limit = rateLimitGuard(rateLimit)
  const requireAdmin = async (request: Request) =>
    await requireAuthenticated(auth, request, ADMIN_ROLES)

  return new Elysia({ name: 'steam' })
    .get(
      '/steam/games',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)
        await requireAdmin(ctx.request)

        return await steam.getGames()
      },
      {
        response: { 200: SteamGamesResponseDTO, ...standardErrors() },
      },
    )
    .post(
      '/steam/import',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        const user = await requireAdmin(ctx.request)
        ctx.set.status = 201

        return await steam.importGames(ctx.body.games, user.id)
      },
      {
        body: SteamImportDTO,
        response: { 201: SteamImportResultDTO, ...standardErrors() },
      },
    )
}

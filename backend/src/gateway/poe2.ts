import { Poe2EventType, UserRole } from '@gmdb/contract'
import { Elysia, t } from 'elysia'
import { authModels, type Authenticator, requireAuthenticated } from '@backend/gateway/auth'
import { apiErrorModels, publicErrors, standardErrors } from '@backend/gateway/errors'
import { HTTP_URL_PATTERN, commonModels } from '@backend/gateway/models'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { UnauthorizedError } from '@backend/utils/errors'
import { RATE_LIMITS } from '@backend/utils/rate-limits'
import { secretsMatch } from '@backend/utils/secrets'
import type {
  Poe2IngestEventInput,
  Poe2IngestResult,
  Poe2Overview,
  Poe2ProfilePatchInput,
  Poe2ProfileView,
} from '@backend/modules/poe2/poe2.types'

const poe2EventTypeSchema = t.Enum(Poe2EventType)
const optionalHttpUrlSchema = t.Nullable(
  t.Union([t.Literal(''), t.String({ maxLength: 500, pattern: HTTP_URL_PATTERN })]),
)

export const poe2Models = {
  Poe2EventType: poe2EventTypeSchema,
  Poe2ProfileDTO: t.Object({
    leagueName: t.String(),
    releaseAt: t.String(),
    characterName: t.String(),
    characterClass: t.String(),
    ascendancy: t.String(),
    buildName: t.String(),
    buildUrl: t.Nullable(t.String()),
    poeNinjaUrl: t.Nullable(t.String()),
    note: t.Nullable(t.String()),
    currentLevel: t.Integer(),
    currentZone: t.Nullable(t.String()),
    currentZoneId: t.Nullable(t.String()),
    currentAreaLevel: t.Nullable(t.Integer()),
    lastEventAt: t.Nullable(t.String()),
    isLive: t.Boolean(),
  }),
  Poe2DeadliestZoneDTO: t.Object({
    zoneId: t.Nullable(t.String()),
    zoneName: t.String(),
    count: t.Integer(),
  }),
  Poe2StatsDTO: t.Object({
    deathCount: t.Integer(),
    zonesVisited: t.Integer(),
    mapsVisited: t.Integer(),
    highestLevel: t.Integer(),
    highestAreaLevel: t.Nullable(t.Integer()),
    firstEventAt: t.Nullable(t.String()),
    deadliestZone: t.Nullable(t.Ref('Poe2DeadliestZoneDTO')),
  }),
  Poe2ActSplitDTO: t.Object({
    act: t.Integer(),
    reachedAt: t.String(),
    elapsedSeconds: t.Integer(),
    level: t.Nullable(t.Integer()),
    zoneId: t.Nullable(t.String()),
    zoneName: t.String(),
  }),
  Poe2EndgameSplitDTO: t.Object({
    reachedAt: t.String(),
    elapsedSeconds: t.Integer(),
    level: t.Nullable(t.Integer()),
    zoneId: t.Nullable(t.String()),
    zoneName: t.String(),
    areaLevel: t.Nullable(t.Integer()),
  }),
  Poe2LevelPointDTO: t.Object({
    level: t.Integer(),
    occurredAt: t.String(),
    zoneId: t.Nullable(t.String()),
    zoneName: t.Nullable(t.String()),
  }),
  Poe2DeathEntryDTO: t.Object({
    id: t.Integer(),
    occurredAt: t.String(),
    level: t.Nullable(t.Integer()),
    zoneId: t.Nullable(t.String()),
    zoneName: t.Nullable(t.String()),
    areaLevel: t.Nullable(t.Integer()),
    characterName: t.Nullable(t.String()),
  }),
  Poe2RecentEventDTO: t.Object({
    id: t.Integer(),
    type: t.Ref('Poe2EventType'),
    occurredAt: t.String(),
    characterName: t.Nullable(t.String()),
    level: t.Nullable(t.Integer()),
    zoneId: t.Nullable(t.String()),
    zoneName: t.Nullable(t.String()),
    areaLevel: t.Nullable(t.Integer()),
    act: t.Nullable(t.Integer()),
  }),
  Poe2OverviewDTO: t.Object({
    profile: t.Ref('Poe2ProfileDTO'),
    stats: t.Ref('Poe2StatsDTO'),
    actSplits: t.Array(t.Ref('Poe2ActSplitDTO')),
    endgameSplit: t.Nullable(t.Ref('Poe2EndgameSplitDTO')),
    levelHistory: t.Array(t.Ref('Poe2LevelPointDTO')),
    deaths: t.Array(t.Ref('Poe2DeathEntryDTO')),
    recentEvents: t.Array(t.Ref('Poe2RecentEventDTO')),
  }),
  Poe2IngestEventDTO: t.Object({
    type: t.Ref('Poe2EventType'),
    occurredAt: t.String({ minLength: 10, maxLength: 64 }),
    characterName: t.Optional(t.Nullable(t.String({ maxLength: 120 }))),
    characterClass: t.Optional(t.Nullable(t.String({ maxLength: 80 }))),
    level: t.Optional(t.Nullable(t.Integer({ minimum: 1, maximum: 100 }))),
    zoneName: t.Optional(t.Nullable(t.String({ maxLength: 200 }))),
    zoneId: t.Optional(t.Nullable(t.String({ maxLength: 200 }))),
    areaLevel: t.Optional(t.Nullable(t.Integer({ minimum: 1, maximum: 120 }))),
    act: t.Optional(t.Nullable(t.Integer({ minimum: 1, maximum: 6 }))),
    fingerprint: t.String({ minLength: 1, maxLength: 512 }),
  }),
  Poe2IngestBatchDTO: t.Object({
    events: t.Array(t.Ref('Poe2IngestEventDTO'), { minItems: 1, maxItems: 100 }),
  }),
  Poe2IngestResultDTO: t.Object({
    received: t.Integer(),
    inserted: t.Integer(),
  }),
  Poe2ProfilePatchDTO: t.Object({
    leagueName: t.Optional(t.String({ minLength: 1, maxLength: 120 })),
    releaseAt: t.Optional(t.String({ minLength: 10, maxLength: 64 })),
    characterName: t.Optional(t.String({ maxLength: 120 })),
    characterClass: t.Optional(t.String({ maxLength: 80 })),
    ascendancy: t.Optional(t.String({ maxLength: 80 })),
    buildName: t.Optional(t.String({ maxLength: 160 })),
    buildUrl: t.Optional(optionalHttpUrlSchema),
    poeNinjaUrl: t.Optional(optionalHttpUrlSchema),
    note: t.Optional(t.Nullable(t.String({ maxLength: 500 }))),
  }),
}

export type Poe2OverviewResponse = Poe2Overview
export type Poe2ProfilePatch = Poe2ProfilePatchInput

export interface Poe2Port {
  getOverview(): Promise<Poe2Overview>
  ingestEvents(events: Poe2IngestEventInput[]): Promise<Poe2IngestResult>
  updateProfile(patch: Poe2ProfilePatchInput): Promise<Poe2ProfileView>
  resetEvents(): Promise<void>
}

export interface Poe2RouteDeps {
  poe2: Poe2Port
  poe2IngestKey: string | undefined
  auth: Authenticator
  rateLimit: RateLimiter
}

export function poe2Routes({ poe2, poe2IngestKey, auth, rateLimit }: Poe2RouteDeps) {
  const limit = rateLimitGuard(rateLimit)

  return new Elysia({ name: 'poe2' })
    .model({ ...apiErrorModels, ...authModels, ...commonModels, ...poe2Models })
    .get(
      '/poe2/overview',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)

        return await poe2.getOverview()
      },
      {
        response: { 200: 'Poe2OverviewDTO' as const, ...publicErrors() },
      },
    )
    .post(
      '/poe2/ingest',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.poe2Ingest)

        if (!secretsMatch(ctx.request.headers.get('x-api-key'), poe2IngestKey)) {
          throw new UnauthorizedError()
        }

        const body = ctx.body as { events: Poe2IngestEventInput[] }
        return await poe2.ingestEvents(body.events)
      },
      {
        body: 'Poe2IngestBatchDTO' as const,
        response: { 200: 'Poe2IngestResultDTO' as const, ...standardErrors() },
      },
    )
    .patch(
      '/poe2/profile',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAuthenticated(auth, ctx.request, [UserRole.ADMIN])

        return await poe2.updateProfile(ctx.body as Poe2ProfilePatchInput)
      },
      {
        body: 'Poe2ProfilePatchDTO' as const,
        response: { 200: 'Poe2ProfileDTO' as const, ...standardErrors() },
      },
    )
    .delete(
      '/poe2/events',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAuthenticated(auth, ctx.request, [UserRole.ADMIN])

        await poe2.resetEvents()
        return { success: true as const }
      },
      {
        response: { 200: 'SuccessResponseDTO' as const, ...standardErrors() },
      },
    )
}

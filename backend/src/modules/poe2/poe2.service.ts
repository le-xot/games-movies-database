import {
  POE2_CLOCK_SKEW_MS,
  Poe2EventType,
  WsEvents,
  detectPoe2Act,
  isPoe2EndgameZone,
  isPoe2HideoutZone,
  isPoe2Live,
  normalizePoe2AscendancyKey,
  normalizePoe2BaseClassKey,
  normalizePoe2ClassKey,
} from '@gmdb/contract'
import { emitWs } from '@backend/modules/websocket/websocket.events'
import { DomainEvents } from '@backend/utils/domain-events'
import { BadRequestError } from '@backend/utils/errors'
import type {
  Poe2ActSplit,
  Poe2DeathEntry,
  Poe2EndgameSplit,
  Poe2EventRecord,
  Poe2IngestEventInput,
  Poe2IngestResult,
  Poe2LevelPoint,
  Poe2Overview,
  Poe2ProfilePatchInput,
  Poe2ProfileRecord,
  Poe2ProfileView,
  Poe2RecentEvent,
} from './poe2.types'

export const DEFAULT_POE2_PROFILE_ID = 'default'
export const DEFAULT_POE2_LEAGUE = 'Conquerors of Wraeclast (1.0)'
export const DEFAULT_POE2_RELEASE_AT = '2026-12-11T19:00:00.000Z'

/** Пауза больше 30 минут без единого события — перерыв между сессиями (в игровое время не идёт). */
const SESSION_GAP_MS = 30 * 60 * 1000
const OVERVIEW_CACHE_TTL_MS = 60_000
const MAX_DEATHS_RETURNED = 200
const MAX_RECENT_EVENTS = 30

export interface Poe2ProfileUpsert {
  leagueName: string
  releaseAt: string
  characterName: string
  characterClass: string
  ascendancy: string
  buildName: string
  buildUrl: string | null
  poeNinjaUrl: string | null
  note: string | null
  currentLevel: number
  currentZone: string | null
  currentZoneId: string | null
  currentAreaLevel: number | null
  lastEventAt: string | null
}

export interface Poe2ProfileSettingsPatch {
  leagueName?: string
  releaseAt?: string
  characterName?: string
  characterClass?: string
  ascendancy?: string
  buildName?: string
  buildUrl?: string | null
  poeNinjaUrl?: string | null
  note?: string | null
}

export interface Poe2ProfileTelemetryPatch {
  characterName?: string
  characterClass?: string
  ascendancy?: string
  currentLevel?: number
  currentZone?: string | null
  currentZoneId?: string | null
  currentAreaLevel?: number | null
  lastEventAt?: string | null
}

export interface Poe2EventInsert {
  type: Poe2EventType
  occurredAt: string
  characterName: string | null
  characterClass: string | null
  level: number | null
  zoneName: string | null
  zoneId: string | null
  areaLevel: number | null
  act: number | null
  fingerprint: string
}

export interface Poe2Repository {
  findProfile(): Promise<Poe2ProfileRecord | null>
  patchProfileSettings(patch: Poe2ProfileSettingsPatch): Promise<Poe2ProfileRecord>
  patchProfileTelemetry(patch: Poe2ProfileTelemetryPatch): Promise<Poe2ProfileRecord>
  findAllEvents(): Promise<Poe2EventRecord[]>
  insertEvents(events: Poe2EventInsert[]): Promise<Poe2EventRecord[]>
  resetEventsAndTelemetry(): Promise<void>
}

export function defaultPoe2ProfileData(): Poe2ProfileUpsert {
  return {
    leagueName: DEFAULT_POE2_LEAGUE,
    releaseAt: DEFAULT_POE2_RELEASE_AT,
    characterName: '',
    characterClass: '',
    ascendancy: '',
    buildName: '',
    buildUrl: null,
    poeNinjaUrl: null,
    note: null,
    currentLevel: 0,
    currentZone: null,
    currentZoneId: null,
    currentAreaLevel: null,
    lastEventAt: null,
  }
}

function toProfileUpsert(record: Poe2ProfileRecord | null): Poe2ProfileUpsert {
  if (!record) return defaultPoe2ProfileData()

  return {
    leagueName: record.leagueName,
    releaseAt: record.releaseAt,
    characterName: record.characterName,
    characterClass: record.characterClass,
    ascendancy: record.ascendancy,
    buildName: record.buildName,
    buildUrl: record.buildUrl,
    poeNinjaUrl: record.poeNinjaUrl,
    note: record.note,
    currentLevel: record.currentLevel,
    currentZone: record.currentZone,
    currentZoneId: record.currentZoneId,
    currentAreaLevel: record.currentAreaLevel,
    lastEventAt: record.lastEventAt,
  }
}

function normalizeOptionalString(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

function parseIsoOrThrow(raw: string, field: string): string {
  const ms = Date.parse(raw)
  if (Number.isNaN(ms)) {
    throw new BadRequestError(`Invalid ISO timestamp in ${field}`)
  }
  return new Date(ms).toISOString()
}

function isForeignCharacter(eventCharName: string | null, trackedCharName: string): boolean {
  if (!trackedCharName || !eventCharName) return false
  return eventCharName.trim().toLowerCase() !== trackedCharName.trim().toLowerCase()
}

interface CachedOverviewSnapshot {
  profileBase: Poe2ProfileUpsert
  stats: Poe2Overview['stats']
  actSplits: Poe2ActSplit[]
  endgameSplit: Poe2EndgameSplit | null
  levelHistory: Poe2LevelPoint[]
  deaths: Poe2DeathEntry[]
  recentEvents: Poe2RecentEvent[]
}

export class Poe2Service {
  private cachedSnapshot: CachedOverviewSnapshot | null = null
  private cacheExpiresAt = 0
  private inflightSnapshot: Promise<CachedOverviewSnapshot> | null = null
  private cacheGeneration = 0

  constructor(
    private readonly repo: Poe2Repository,
    private readonly events: DomainEvents,
    private readonly now: () => number = () => Date.now(),
  ) {}

  private invalidateCache(): void {
    this.cachedSnapshot = null
    this.cacheExpiresAt = 0
    this.cacheGeneration += 1
    this.inflightSnapshot = null
  }

  private getSnapshot(nowMs: number): Promise<CachedOverviewSnapshot> {
    if (this.cachedSnapshot && nowMs < this.cacheExpiresAt) {
      return Promise.resolve(this.cachedSnapshot)
    }
    if (this.inflightSnapshot) {
      return this.inflightSnapshot
    }

    const generation = this.cacheGeneration
    const pending = this.buildOverviewSnapshot()
      .then((snapshot) => {
        if (generation === this.cacheGeneration) {
          this.cachedSnapshot = snapshot
          this.cacheExpiresAt = nowMs + OVERVIEW_CACHE_TTL_MS
        }
        return snapshot
      })
      .finally(() => {
        if (this.inflightSnapshot === pending) {
          this.inflightSnapshot = null
        }
      })

    this.inflightSnapshot = pending
    return pending
  }

  async getOverview(): Promise<Poe2Overview> {
    const nowMs = this.now()
    const snapshot = await this.getSnapshot(nowMs)

    return {
      profile: {
        ...snapshot.profileBase,
        isLive: isPoe2Live(snapshot.profileBase.lastEventAt, nowMs),
      },
      stats: snapshot.stats,
      actSplits: snapshot.actSplits,
      endgameSplit: snapshot.endgameSplit,
      levelHistory: snapshot.levelHistory,
      deaths: snapshot.deaths,
      recentEvents: snapshot.recentEvents,
    }
  }

  private async buildOverviewSnapshot(): Promise<CachedOverviewSnapshot> {
    const [profileRow, allEvents] = await Promise.all([
      this.repo.findProfile(),
      this.repo.findAllEvents(),
    ])

    const base = toProfileUpsert(profileRow)
    const trackedCharName = base.characterName

    // `allEvents` приходит отсортированным по возрастанию `occurredAt, id`.
    const relevantEvents = allEvents.filter(
      (event) =>
        event.type === Poe2EventType.ZONE_ENTER ||
        !isForeignCharacter(event.characterName, trackedCharName),
    )

    const firstEventAt = relevantEvents[0]?.occurredAt ?? null

    const actMap = new Map<number, Poe2ActSplit>()
    let endgameSplit: Poe2EndgameSplit | null = null
    const levelMap = new Map<number, Poe2LevelPoint>()
    const deathsAsc: Poe2DeathEntry[] = []
    const deathsByZone = new Map<
      string,
      { zoneId: string | null; zoneName: string; count: number }
    >()

    const visitedZones = new Set<string>()
    let mapsVisited = 0
    let highestAreaLevel: number | null = base.currentAreaLevel
    let activePlayMs = 0
    let prevEventMs: number | null = null

    for (const event of relevantEvents) {
      const eventMs = Date.parse(event.occurredAt)
      if (prevEventMs !== null) {
        const gapMs = eventMs - prevEventMs
        if (gapMs > 0 && gapMs <= SESSION_GAP_MS) {
          activePlayMs += gapMs
        }
      }
      prevEventMs = eventMs
      const elapsedSeconds = Math.round(activePlayMs / 1000)

      if (
        event.areaLevel !== null &&
        (highestAreaLevel === null || event.areaLevel > highestAreaLevel)
      ) {
        highestAreaLevel = event.areaLevel
      }

      if (event.type === Poe2EventType.ZONE_ENTER) {
        if (!isPoe2HideoutZone(event.zoneId, event.zoneName)) {
          const visitKey = event.zoneId
            ? `id:${event.zoneId.toLowerCase()}`
            : event.zoneName
              ? `name:${event.zoneName.toLowerCase()}`
              : null
          if (visitKey) visitedZones.add(visitKey)
        }
        const act = event.act ?? detectPoe2Act(event.zoneId) ?? null
        if (act !== null && act >= 1 && act <= 6 && !actMap.has(act) && event.zoneName) {
          actMap.set(act, {
            act,
            reachedAt: event.occurredAt,
            elapsedSeconds,
            level: event.level,
            zoneId: event.zoneId,
            zoneName: event.zoneName,
          })
        }

        if (isPoe2EndgameZone(event.zoneId, event.areaLevel, event.zoneName)) {
          mapsVisited += 1
          if (!endgameSplit && event.zoneName) {
            endgameSplit = {
              reachedAt: event.occurredAt,
              elapsedSeconds,
              level: event.level,
              zoneId: event.zoneId,
              zoneName: event.zoneName,
              areaLevel: event.areaLevel,
            }
          }
        }
      } else if (event.type === Poe2EventType.LEVEL_UP) {
        if (event.level !== null && !levelMap.has(event.level)) {
          levelMap.set(event.level, {
            level: event.level,
            occurredAt: event.occurredAt,
            zoneId: event.zoneId,
            zoneName: event.zoneName,
          })
        }
      } else if (event.type === Poe2EventType.DEATH) {
        deathsAsc.push({
          id: event.id,
          occurredAt: event.occurredAt,
          level: event.level,
          zoneId: event.zoneId,
          zoneName: event.zoneName,
          areaLevel: event.areaLevel,
          characterName: event.characterName,
        })
        const zoneKey = event.zoneId
          ? `id:${event.zoneId.toLowerCase()}`
          : event.zoneName
            ? `name:${event.zoneName.toLowerCase()}`
            : null
        if (zoneKey) {
          const prev = deathsByZone.get(zoneKey)
          deathsByZone.set(zoneKey, {
            zoneId: event.zoneId ?? prev?.zoneId ?? null,
            zoneName: event.zoneName ?? prev?.zoneName ?? event.zoneId ?? '',
            count: (prev?.count ?? 0) + 1,
          })
        }
      }
    }

    let deadliestZone: { zoneId: string | null; zoneName: string; count: number } | null = null
    for (const entry of deathsByZone.values()) {
      if (!deadliestZone || entry.count > deadliestZone.count) {
        deadliestZone = entry
      }
    }

    const actSplits = [...actMap.values()].sort((a, b) => a.act - b.act)
    const levelHistory = [...levelMap.values()].sort(
      (a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || a.level - b.level,
    )
    const deaths = deathsAsc.slice(-MAX_DEATHS_RETURNED).reverse()
    const recentEvents: Poe2RecentEvent[] = relevantEvents
      .slice(-MAX_RECENT_EVENTS)
      .reverse()
      .map((event) => ({
        id: event.id,
        type: event.type,
        occurredAt: event.occurredAt,
        characterName: event.characterName,
        level: event.level,
        zoneId: event.zoneId,
        zoneName: event.zoneName,
        areaLevel: event.areaLevel,
        act: event.act,
      }))

    return {
      profileBase: base,
      stats: {
        deathCount: deathsAsc.length,
        zonesVisited: visitedZones.size,
        mapsVisited,
        highestAreaLevel,
        firstEventAt,
        deadliestZone,
      },
      actSplits,
      endgameSplit,
      levelHistory,
      deaths,
      recentEvents,
    }
  }

  async ingestEvents(rawEvents: Poe2IngestEventInput[]): Promise<Poe2IngestResult> {
    if (rawEvents.length === 0) {
      return { received: 0, inserted: 0 }
    }

    const normalized: Poe2EventInsert[] = rawEvents
      .map((event) => {
        const occurredAt = parseIsoOrThrow(event.occurredAt, 'occurredAt')
        const fingerprint = event.fingerprint.trim()
        if (!fingerprint) {
          throw new BadRequestError('Event fingerprint must not be empty')
        }

        const zoneId = normalizeOptionalString(event.zoneId)
        const detectedAct = event.act ?? detectPoe2Act(zoneId) ?? null
        const act =
          detectedAct !== null && detectedAct >= 1 && detectedAct <= 6 ? detectedAct : null

        const rawClass = normalizeOptionalString(event.characterClass)
        const canonicalClass =
          normalizePoe2BaseClassKey(rawClass) ?? normalizePoe2AscendancyKey(rawClass) ?? rawClass

        return {
          type: event.type,
          occurredAt,
          characterName: normalizeOptionalString(event.characterName),
          characterClass: canonicalClass,
          level: event.level ?? null,
          zoneName: normalizeOptionalString(event.zoneName),
          zoneId,
          areaLevel: event.areaLevel ?? null,
          act,
          fingerprint,
        }
      })
      .sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt))

    const insertedEvents = await this.repo.insertEvents(normalized)
    if (insertedEvents.length === 0) {
      return { received: normalized.length, inserted: 0 }
    }

    const existing = toProfileUpsert(await this.repo.findProfile())
    const nowMs = this.now()
    const maxAllowedMs = nowMs + POE2_CLOCK_SKEW_MS
    let lastEventMs = existing.lastEventAt ? Date.parse(existing.lastEventAt) : -Infinity
    let trackedCharName = existing.characterName
    let currentClass = existing.characterClass
    let currentAscendancy = existing.ascendancy
    let currentLevel = existing.currentLevel
    const telemetryPatch: Poe2ProfileTelemetryPatch = {}

    const sortedInserted = [...insertedEvents].sort(
      (a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || a.id - b.id,
    )

    for (const event of sortedInserted) {
      const eventMs = Date.parse(event.occurredAt)
      const isForeign =
        event.type !== Poe2EventType.ZONE_ENTER &&
        isForeignCharacter(event.characterName, trackedCharName)

      if (isForeign) continue

      const isForwardEvent = eventMs >= lastEventMs && eventMs <= maxAllowedMs

      // Авто-определяем владельца только из LEVEL_UP (не из чужой DEATH в убежище/пати).
      if (event.type === Poe2EventType.LEVEL_UP && event.characterName && !trackedCharName) {
        trackedCharName = event.characterName
        telemetryPatch.characterName = trackedCharName
      }

      if (event.characterClass) {
        const baseKey = normalizePoe2BaseClassKey(event.characterClass)
        const ascendancyKey = normalizePoe2AscendancyKey(event.characterClass)

        if (baseKey) {
          if ((isForwardEvent || !currentClass) && baseKey !== currentClass) {
            currentClass = baseKey
            telemetryPatch.characterClass = baseKey
          }
        } else if (ascendancyKey) {
          if ((isForwardEvent || !currentAscendancy) && ascendancyKey !== currentAscendancy) {
            currentAscendancy = ascendancyKey
            telemetryPatch.ascendancy = ascendancyKey
          }
        } else if (!currentClass) {
          currentClass = event.characterClass
          telemetryPatch.characterClass = event.characterClass
        }
      }

      if (isForwardEvent) {
        lastEventMs = eventMs
        telemetryPatch.lastEventAt = event.occurredAt

        if (event.type === Poe2EventType.ZONE_ENTER && (event.zoneName || event.zoneId)) {
          telemetryPatch.currentZone = event.zoneName
          telemetryPatch.currentZoneId = event.zoneId
          telemetryPatch.currentAreaLevel = event.areaLevel
        }
      }

      if (event.type === Poe2EventType.LEVEL_UP && event.level !== null && event.level > 0) {
        if (event.level > currentLevel || isForwardEvent) {
          currentLevel = event.level
          telemetryPatch.currentLevel = event.level
        }
      }
    }

    if (Object.keys(telemetryPatch).length > 0) {
      await this.repo.patchProfileTelemetry(telemetryPatch)
    }

    this.invalidateCache()
    emitWs(this.events, WsEvents.UPDATE_POE2, { action: 'event' })

    return { received: normalized.length, inserted: insertedEvents.length }
  }

  async updateProfile(patch: Poe2ProfilePatchInput): Promise<Poe2ProfileView> {
    const settingsPatch: Poe2ProfileSettingsPatch = {}

    if (patch.leagueName !== undefined) {
      const trimmed = patch.leagueName.trim()
      if (trimmed) settingsPatch.leagueName = trimmed
    }
    if (patch.releaseAt !== undefined) {
      settingsPatch.releaseAt = parseIsoOrThrow(patch.releaseAt, 'releaseAt')
    }
    if (patch.characterName !== undefined) {
      settingsPatch.characterName = patch.characterName.trim()
    }
    if (patch.characterClass !== undefined) {
      const trimmed = patch.characterClass.trim()
      settingsPatch.characterClass =
        normalizePoe2BaseClassKey(trimmed) ?? normalizePoe2ClassKey(trimmed) ?? trimmed
    }
    if (patch.ascendancy !== undefined) {
      const trimmed = patch.ascendancy.trim()
      settingsPatch.ascendancy = normalizePoe2AscendancyKey(trimmed) ?? trimmed
    }
    if (patch.buildName !== undefined) {
      settingsPatch.buildName = patch.buildName.trim()
    }
    if (patch.buildUrl !== undefined) {
      settingsPatch.buildUrl = normalizeOptionalString(patch.buildUrl)
    }
    if (patch.poeNinjaUrl !== undefined) {
      settingsPatch.poeNinjaUrl = normalizeOptionalString(patch.poeNinjaUrl)
    }
    if (patch.note !== undefined) {
      settingsPatch.note = normalizeOptionalString(patch.note)
    }

    const saved = await this.repo.patchProfileSettings(settingsPatch)
    this.invalidateCache()
    emitWs(this.events, WsEvents.UPDATE_POE2, { action: 'profile' })

    return {
      ...toProfileUpsert(saved),
      isLive: isPoe2Live(saved.lastEventAt, this.now()),
    }
  }

  async resetEvents(): Promise<void> {
    await this.repo.resetEventsAndTelemetry()
    this.invalidateCache()
    emitWs(this.events, WsEvents.UPDATE_POE2, { action: 'reset' })
  }
}

import {
  Poe2EventType,
  WsEvents,
  detectPoe2Act,
  isPoe2EndgameZone,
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

/** Считаем игрока «в игре», если последнее событие из `Client.txt` было не позже 20 минут назад. */
const LIVE_WINDOW_MS = 20 * 60 * 1000
/** Пауза больше 30 минут без единого события — перерыв между сессиями (в игровое время не идёт). */
const SESSION_GAP_MS = 30 * 60 * 1000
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
  upsertProfile(data: Poe2ProfileUpsert): Promise<Poe2ProfileRecord>
  findAllEvents(): Promise<Poe2EventRecord[]>
  insertEvents(events: Poe2EventInsert[]): Promise<number>
  clearEvents(): Promise<void>
}

function defaultProfileData(): Poe2ProfileUpsert {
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
  if (!record) return defaultProfileData()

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

export class Poe2Service {
  constructor(
    private readonly repo: Poe2Repository,
    private readonly events: DomainEvents,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async getOverview(): Promise<Poe2Overview> {
    const [profileRow, allEvents] = await Promise.all([
      this.repo.findProfile(),
      this.repo.findAllEvents(),
    ])

    const base = toProfileUpsert(profileRow)
    const nowMs = this.now()
    const isLive =
      base.lastEventAt !== null && nowMs - Date.parse(base.lastEventAt) <= LIVE_WINDOW_MS

    const profile: Poe2ProfileView = {
      ...base,
      isLive,
    }

    // `allEvents` приходит отсортированным по возрастанию `occurredAt, id`.
    const firstEventAt = allEvents[0]?.occurredAt ?? null

    const actMap = new Map<number, Poe2ActSplit>()
    let endgameSplit: Poe2EndgameSplit | null = null
    const levelMap = new Map<number, Poe2LevelPoint>()
    const deathsAsc: Poe2DeathEntry[] = []
    const deathsByZone = new Map<
      string,
      { zoneId: string | null; zoneName: string; count: number }
    >()

    let zonesVisited = 0
    let mapsVisited = 0
    let highestLevel = base.currentLevel
    let highestAreaLevel: number | null = base.currentAreaLevel
    let activePlayMs = 0
    let prevEventMs: number | null = null

    for (const event of allEvents) {
      const eventMs = Date.parse(event.occurredAt)
      if (prevEventMs !== null) {
        const gapMs = eventMs - prevEventMs
        if (gapMs > 0 && gapMs <= SESSION_GAP_MS) {
          activePlayMs += gapMs
        }
      }
      prevEventMs = eventMs
      const elapsedSeconds = Math.round(activePlayMs / 1000)

      if (event.level !== null && event.level > highestLevel) {
        highestLevel = event.level
      }
      if (
        event.areaLevel !== null &&
        (highestAreaLevel === null || event.areaLevel > highestAreaLevel)
      ) {
        highestAreaLevel = event.areaLevel
      }

      if (event.type === Poe2EventType.ZONE_ENTER) {
        zonesVisited += 1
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
    const levelHistory = [...levelMap.values()].sort((a, b) => a.level - b.level)
    const deaths = deathsAsc.slice(-MAX_DEATHS_RETURNED).reverse()
    const recentEvents: Poe2RecentEvent[] = allEvents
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
      profile,
      stats: {
        deathCount: deathsAsc.length,
        zonesVisited,
        mapsVisited,
        highestLevel,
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
        const zoneId = normalizeOptionalString(event.zoneId)
        const detectedAct = event.act ?? detectPoe2Act(zoneId) ?? null
        const act =
          detectedAct !== null && detectedAct >= 1 && detectedAct <= 6 ? detectedAct : null

        const rawClass = normalizeOptionalString(event.characterClass)
        const canonicalClass = normalizePoe2ClassKey(rawClass) ?? rawClass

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
          fingerprint: event.fingerprint.trim(),
        }
      })
      .sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt))

    const inserted = await this.repo.insertEvents(normalized)

    const existing = toProfileUpsert(await this.repo.findProfile())
    let lastEventMs = existing.lastEventAt ? Date.parse(existing.lastEventAt) : -Infinity
    let profileChanged = false

    for (const event of normalized) {
      const eventMs = Date.parse(event.occurredAt)
      if (eventMs < lastEventMs) continue

      lastEventMs = eventMs
      existing.lastEventAt = event.occurredAt
      profileChanged = true

      if (event.characterName) {
        existing.characterName = event.characterName
      }
      if (event.characterClass) {
        const canonical = normalizePoe2ClassKey(event.characterClass)
        if (
          !existing.characterClass ||
          (canonical && !normalizePoe2ClassKey(existing.characterClass))
        ) {
          existing.characterClass = canonical ?? event.characterClass
        }
      }

      if (event.type === Poe2EventType.ZONE_ENTER) {
        if (event.zoneName) existing.currentZone = event.zoneName
        existing.currentZoneId = event.zoneId
        existing.currentAreaLevel = event.areaLevel
      }

      if (event.level !== null && event.level > 0) {
        if (event.type === Poe2EventType.LEVEL_UP || event.level > existing.currentLevel) {
          existing.currentLevel = event.level
        }
      }
    }

    if (profileChanged) {
      await this.repo.upsertProfile(existing)
    }

    if (inserted > 0 || profileChanged) {
      emitWs(this.events, WsEvents.UPDATE_POE2, { action: 'event' })
    }

    return { received: normalized.length, inserted }
  }

  async updateProfile(patch: Poe2ProfilePatchInput): Promise<Poe2ProfileView> {
    const next = toProfileUpsert(await this.repo.findProfile())

    if (patch.leagueName !== undefined) {
      const trimmed = patch.leagueName.trim()
      if (trimmed) next.leagueName = trimmed
    }
    if (patch.releaseAt !== undefined) {
      next.releaseAt = parseIsoOrThrow(patch.releaseAt, 'releaseAt')
    }
    if (patch.characterName !== undefined) next.characterName = patch.characterName.trim()
    if (patch.characterClass !== undefined) {
      const trimmed = patch.characterClass.trim()
      next.characterClass = normalizePoe2ClassKey(trimmed) ?? trimmed
    }
    if (patch.ascendancy !== undefined) {
      const trimmed = patch.ascendancy.trim()
      next.ascendancy = normalizePoe2ClassKey(trimmed) ?? trimmed
    }
    if (patch.buildName !== undefined) next.buildName = patch.buildName.trim()
    if (patch.buildUrl !== undefined) next.buildUrl = normalizeOptionalString(patch.buildUrl)
    if (patch.poeNinjaUrl !== undefined) {
      next.poeNinjaUrl = normalizeOptionalString(patch.poeNinjaUrl)
    }
    if (patch.note !== undefined) next.note = normalizeOptionalString(patch.note)

    const saved = await this.repo.upsertProfile(next)
    emitWs(this.events, WsEvents.UPDATE_POE2, { action: 'profile' })

    const isLive =
      saved.lastEventAt !== null && this.now() - Date.parse(saved.lastEventAt) <= LIVE_WINDOW_MS

    return { ...toProfileUpsert(saved), isLive }
  }

  async resetEvents(): Promise<void> {
    await this.repo.clearEvents()
    const next = toProfileUpsert(await this.repo.findProfile())
    next.currentLevel = 0
    next.currentZone = null
    next.currentZoneId = null
    next.currentAreaLevel = null
    next.lastEventAt = null
    await this.repo.upsertProfile(next)

    emitWs(this.events, WsEvents.UPDATE_POE2, { action: 'reset' })
  }
}

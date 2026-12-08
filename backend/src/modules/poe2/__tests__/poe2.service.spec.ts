import { describe, expect, it, mock } from 'bun:test'
import {
  Poe2EventType,
  WsEvents,
  normalizePoe2ClassKey,
  resolvePoe2ClassLabel,
  resolvePoe2ZoneLabel,
} from '@gmdb/contract'
import { DomainEvents } from '@backend/utils/domain-events'
import {
  DEFAULT_POE2_LEAGUE,
  DEFAULT_POE2_PROFILE_ID,
  Poe2Service,
  type Poe2EventInsert,
  type Poe2ProfileUpsert,
  type Poe2Repository,
} from '../poe2.service'
import type { Poe2EventRecord, Poe2ProfileRecord } from '../poe2.types'

function createInMemoryRepo(): Poe2Repository {
  let profile: Poe2ProfileRecord | null = null
  const events: Poe2EventRecord[] = []
  let nextId = 1

  return {
    findProfile: async () => profile,
    upsertProfile: async (data: Poe2ProfileUpsert) => {
      profile = {
        id: DEFAULT_POE2_PROFILE_ID,
        ...data,
        updatedAt: '2026-12-11T19:00:00.000Z',
      }
      return profile
    },
    findAllEvents: async () =>
      [...events].sort(
        (a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || a.id - b.id,
      ),
    insertEvents: async (batch: Poe2EventInsert[]) => {
      let inserted = 0
      for (const item of batch) {
        if (events.some((existing) => existing.fingerprint === item.fingerprint)) continue
        events.push({
          id: nextId++,
          ...item,
          createdAt: item.occurredAt,
        })
        inserted += 1
      }
      return inserted
    },
    clearEvents: async () => {
      events.length = 0
    },
  }
}

describe('Poe2Service', () => {
  it('returns default overview before any events arrive', async () => {
    const repo = createInMemoryRepo()
    const emitter = new DomainEvents()
    const service = new Poe2Service(repo, emitter, () => Date.parse('2026-12-08T14:00:00.000Z'))

    const overview = await service.getOverview()

    expect(overview.profile.leagueName).toBe(DEFAULT_POE2_LEAGUE)
    expect(overview.profile.isLive).toBe(false)
    expect(overview.stats.deathCount).toBe(0)
    expect(overview.actSplits).toEqual([])
    expect(overview.endgameSplit).toBeNull()
  })

  it('ingests events idempotently, computes splits/deaths/stats, and emits WS updates', async () => {
    const repo = createInMemoryRepo()
    const emitter = new DomainEvents()
    const onWs = mock(() => {})
    emitter.on(WsEvents.UPDATE_POE2, onWs)

    const nowMs = Date.parse('2026-12-11T21:10:00.000Z')
    const service = new Poe2Service(repo, emitter, () => nowMs)

    const batch = [
      {
        type: Poe2EventType.ZONE_ENTER,
        occurredAt: '2026-12-11T19:00:00.000Z',
        zoneName: 'Берег реки',
        zoneId: 'G1_1',
        areaLevel: 1,
        fingerprint: 'z1',
      },
      {
        type: Poe2EventType.LEVEL_UP,
        occurredAt: '2026-12-11T19:20:00.000Z',
        characterName: 'Lexot',
        characterClass: 'Дуэлянт',
        level: 10,
        zoneName: 'Берег реки',
        zoneId: 'G1_1',
        fingerprint: 'l10',
      },
      {
        type: Poe2EventType.DEATH,
        occurredAt: '2026-12-11T19:45:00.000Z',
        characterName: 'Lexot',
        level: 10,
        zoneName: 'Храм Ваал',
        zoneId: 'G3_10',
        areaLevel: 11,
        fingerprint: 'd1',
      },
      {
        type: Poe2EventType.DEATH,
        occurredAt: '2026-12-11T19:47:00.000Z',
        characterName: 'Lexot',
        level: 10,
        zoneName: 'Vaal Temple',
        zoneId: 'G3_10',
        areaLevel: 11,
        fingerprint: 'd2',
      },
      // Пауза > 30 мин (сон/перерыв 1ч 13м) не должна плюсоваться в игровое время.
      {
        type: Poe2EventType.ZONE_ENTER,
        occurredAt: '2026-12-11T21:00:00.000Z',
        zoneName: 'Augury',
        zoneId: 'MapAugury',
        areaLevel: 65,
        level: 65,
        fingerprint: 'm1',
      },
    ]

    const first = await service.ingestEvents(batch)
    expect(first).toEqual({ received: 5, inserted: 5 })
    expect(onWs).toHaveBeenCalledTimes(1)

    // Повторная отправка тех же событий не плодит дубли.
    const second = await service.ingestEvents(batch)
    expect(second).toEqual({ received: 5, inserted: 0 })

    const overview = await service.getOverview()
    expect(overview.profile.isLive).toBe(true)
    expect(overview.profile.characterName).toBe('Lexot')
    expect(overview.profile.characterClass).toBe('duelist')
    expect(overview.profile.currentZone).toBe('Augury')
    expect(overview.profile.currentLevel).toBe(65)
    expect(overview.stats.deathCount).toBe(2)
    expect(overview.stats.mapsVisited).toBe(1)
    expect(overview.stats.deadliestZone).toEqual({
      zoneId: 'G3_10',
      zoneName: 'Vaal Temple',
      count: 2,
    })
    expect(normalizePoe2ClassKey('Дуэлянт')).toBe('duelist')
    expect(resolvePoe2ClassLabel('duelist', 'ru')).toBe('Дуэлянт')
    expect(resolvePoe2ClassLabel('duelist', 'en')).toBe('Duelist')
    expect(resolvePoe2ZoneLabel('MapAugury', 'Augury', 'ru')).toBe('Предзнаменование')
    expect(resolvePoe2ZoneLabel('G5_unknown', 'Огненный зал', 'ru')).toBe('Огненный зал')
    expect(overview.actSplits).toHaveLength(1)
    expect(overview.actSplits[0]?.act).toBe(1)
    // Активное время: 20м + 25м + 2м = 47м (2820с), а пауза 1ч 13м до 21:00 отсечена.
    expect(overview.endgameSplit).toMatchObject({
      zoneName: 'Augury',
      elapsedSeconds: 2820,
    })

    // Сброс очищает события и live-поля, но сохраняет настройки лиги/билда.
    await service.updateProfile({ buildName: 'Bleed Cyclone', buildUrl: 'https://pobb.in/abc' })
    await service.resetEvents()

    const afterReset = await service.getOverview()
    expect(afterReset.profile.buildName).toBe('Bleed Cyclone')
    expect(afterReset.profile.currentLevel).toBe(0)
    expect(afterReset.profile.currentZone).toBeNull()
    expect(afterReset.stats.deathCount).toBe(0)
    expect(afterReset.recentEvents).toEqual([])
  })
})

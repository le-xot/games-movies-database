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
  defaultPoe2ProfileData,
  type Poe2EventInsert,
  type Poe2ProfileSettingsPatch,
  type Poe2ProfileTelemetryPatch,
  type Poe2Repository,
} from '../poe2.service'
import type { Poe2EventRecord, Poe2ProfileRecord } from '../poe2.types'

function createInMemoryRepo() {
  let profile: Poe2ProfileRecord | null = null
  const events: Poe2EventRecord[] = []
  let nextId = 1
  let findAllCalls = 0

  const ensureProfile = (): Poe2ProfileRecord => {
    if (!profile) {
      profile = {
        id: DEFAULT_POE2_PROFILE_ID,
        ...defaultPoe2ProfileData(),
        updatedAt: '2026-12-11T19:00:00.000Z',
      }
    }
    return profile
  }

  const repo: Poe2Repository = {
    findProfile: async () => profile,
    patchProfileSettings: async (patch: Poe2ProfileSettingsPatch) => {
      const current = ensureProfile()
      profile = {
        ...current,
        ...patch,
        updatedAt: '2026-12-11T19:00:00.000Z',
      }
      return profile
    },
    patchProfileTelemetry: async (patch: Poe2ProfileTelemetryPatch) => {
      const current = ensureProfile()
      profile = {
        ...current,
        ...patch,
        updatedAt: '2026-12-11T19:00:00.000Z',
      }
      return profile
    },
    findAllEvents: async () => {
      findAllCalls += 1
      return [...events].sort(
        (a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || a.id - b.id,
      )
    },
    insertEvents: async (batch: Poe2EventInsert[]) => {
      const inserted: Poe2EventRecord[] = []
      for (const item of batch) {
        if (events.some((existing) => existing.fingerprint === item.fingerprint)) continue
        const row: Poe2EventRecord = {
          id: nextId++,
          ...item,
          createdAt: item.occurredAt,
        }
        events.push(row)
        inserted.push(row)
      }
      return inserted
    },
    resetEventsAndTelemetry: async () => {
      events.length = 0
      const current = ensureProfile()
      profile = {
        ...current,
        currentLevel: 0,
        currentZone: null,
        currentZoneId: null,
        currentAreaLevel: null,
        lastEventAt: null,
        updatedAt: '2026-12-11T19:00:00.000Z',
      }
    },
  }

  return {
    repo,
    getFindAllCalls: () => findAllCalls,
  }
}

describe('Poe2Service', () => {
  it('returns default overview before any events arrive', async () => {
    const { repo } = createInMemoryRepo()
    const emitter = new DomainEvents()
    const service = new Poe2Service(repo, emitter, () => Date.parse('2026-12-08T14:00:00.000Z'))

    const overview = await service.getOverview()

    expect(overview.profile.leagueName).toBe(DEFAULT_POE2_LEAGUE)
    expect(overview.profile.isLive).toBe(false)
    expect(overview.stats.deathCount).toBe(0)
    expect(overview.actSplits).toEqual([])
    expect(overview.endgameSplit).toBeNull()
  })

  it('ingests events idempotently, computes splits/deaths/stats, and emits WS updates only on real inserts', async () => {
    const { repo, getFindAllCalls } = createInMemoryRepo()
    const emitter = new DomainEvents()
    const onWs = mock(() => {})
    emitter.on(WsEvents.UPDATE_POE2, onWs)

    let nowMs = Date.parse('2026-12-11T21:19:45.000Z')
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
      {
        type: Poe2EventType.LEVEL_UP,
        occurredAt: '2026-12-11T21:00:00.000Z',
        characterName: 'Lexot',
        characterClass: 'Duelist',
        level: 65,
        zoneName: 'Augury',
        zoneId: 'MapAugury',
        fingerprint: 'l65',
      },
    ]

    const first = await service.ingestEvents(batch)
    expect(first).toEqual({ received: 6, inserted: 6 })
    expect(onWs).toHaveBeenCalledTimes(1)

    // Повторная отправка тех же событий не плодит дубли и не шлёт повторный WS.
    const second = await service.ingestEvents(batch)
    expect(second).toEqual({ received: 6, inserted: 0 })
    expect(onWs).toHaveBeenCalledTimes(1)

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

    // Повторный getOverview() в рамках TTL (20с) читается из кэша, а isLive пересчитывается от now().
    expect(getFindAllCalls()).toBe(1)
    nowMs = Date.parse('2026-12-11T21:20:05.000Z')
    const cachedExpired = await service.getOverview()
    expect(getFindAllCalls()).toBe(1)
    expect(cachedExpired.profile.isLive).toBe(false)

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

  it('backfills character and level when historical events arrive after a live event', async () => {
    const { repo } = createInMemoryRepo()
    const emitter = new DomainEvents()
    const service = new Poe2Service(repo, emitter, () => Date.parse('2026-12-11T21:05:00.000Z'))

    // 1. Live-вотчер поймал только вход в зону (уровень и имя ещё неизвестны).
    await service.ingestEvents([
      {
        type: Poe2EventType.ZONE_ENTER,
        occurredAt: '2026-12-11T21:00:00.000Z',
        zoneName: 'Augury',
        zoneId: 'MapAugury',
        areaLevel: 65,
        fingerprint: 'live-zone',
      },
    ])

    // 2. Затем запустили --backfill с более ранним апом уровня.
    await service.ingestEvents([
      {
        type: Poe2EventType.LEVEL_UP,
        occurredAt: '2026-12-11T19:20:00.000Z',
        characterName: 'Lexot',
        characterClass: 'Duelist',
        level: 42,
        zoneName: 'The Riverbank',
        zoneId: 'G1_1',
        fingerprint: 'bf-lvl-42',
      },
    ])

    const overview = await service.getOverview()
    expect(overview.profile.characterName).toBe('Lexot')
    expect(overview.profile.characterClass).toBe('duelist')
    expect(overview.profile.currentLevel).toBe(42)
    // Более свежая зона и lastEventAt не откатываются на backfill.
    expect(overview.profile.currentZone).toBe('Augury')
    expect(overview.profile.lastEventAt).toBe('2026-12-11T21:00:00.000Z')
  })

  it('ignores party members deaths and level-ups once owner character is known', async () => {
    const { repo } = createInMemoryRepo()
    const emitter = new DomainEvents()
    const service = new Poe2Service(repo, emitter, () => Date.parse('2026-12-11T20:10:00.000Z'))

    await service.ingestEvents([
      {
        type: Poe2EventType.LEVEL_UP,
        occurredAt: '2026-12-11T19:10:00.000Z',
        characterName: 'Lexot',
        characterClass: 'Warrior',
        level: 15,
        fingerprint: 'own-lvl-15',
      },
      {
        type: Poe2EventType.LEVEL_UP,
        occurredAt: '2026-12-11T19:12:00.000Z',
        characterName: 'RandomTrader',
        characterClass: 'Monk',
        level: 90,
        fingerprint: 'other-lvl-90',
      },
      {
        type: Poe2EventType.DEATH,
        occurredAt: '2026-12-11T19:15:00.000Z',
        characterName: 'RandomTrader',
        level: 90,
        zoneName: 'Augury',
        zoneId: 'MapAugury',
        fingerprint: 'other-death',
      },
    ])

    const overview = await service.getOverview()
    expect(overview.profile.characterName).toBe('Lexot')
    expect(overview.profile.characterClass).toBe('warrior')
    expect(overview.profile.currentLevel).toBe(15)
    expect(overview.stats.deathCount).toBe(0)
    expect(overview.deaths).toEqual([])
    expect(overview.levelHistory.map((p) => p.level)).toEqual([15])
    expect(overview.recentEvents).toHaveLength(1)
  })

  it('normalizes ascendancy without Ranger/Pathfinder collision and updates ascendancy from level-up', async () => {
    const { repo } = createInMemoryRepo()
    const emitter = new DomainEvents()
    const service = new Poe2Service(repo, emitter, () => Date.parse('2026-12-11T20:10:00.000Z'))

    const updated = await service.updateProfile({
      characterClass: 'Следопыт',
      ascendancy: 'Следопыт',
    })
    expect(updated.characterClass).toBe('ranger')
    expect(updated.ascendancy).toBe('pathfinder')

    await service.ingestEvents([
      {
        type: Poe2EventType.LEVEL_UP,
        occurredAt: '2026-12-11T20:00:00.000Z',
        characterName: 'Lexot',
        characterClass: 'Deadeye',
        level: 40,
        fingerprint: 'asc-deadeye',
      },
    ])

    const overview = await service.getOverview()
    expect(overview.profile.characterClass).toBe('ranger')
    expect(overview.profile.ascendancy).toBe('deadeye')
  })

  it('sorts levelHistory chronologically by occurredAt even when lower levels arrive later', async () => {
    const { repo } = createInMemoryRepo()
    const emitter = new DomainEvents()
    const service = new Poe2Service(repo, emitter, () => Date.parse('2026-12-12T12:00:00.000Z'))

    await service.ingestEvents([
      {
        type: Poe2EventType.LEVEL_UP,
        occurredAt: '2026-12-11T20:00:00.000Z',
        characterName: 'Lexot',
        level: 30,
        fingerprint: 'lvl-30',
      },
      {
        type: Poe2EventType.LEVEL_UP,
        occurredAt: '2026-12-12T10:00:00.000Z',
        characterName: 'Lexot',
        level: 5,
        fingerprint: 'lvl-5',
      },
    ])

    const overview = await service.getOverview()
    expect(overview.levelHistory.map((p) => p.level)).toEqual([30, 5])
  })

  it('counts unique non-hideout zones for zonesVisited without inflating on hideout returns', async () => {
    const { repo } = createInMemoryRepo()
    const emitter = new DomainEvents()
    const service = new Poe2Service(repo, emitter, () => Date.parse('2026-12-11T21:10:00.000Z'))

    await service.ingestEvents([
      {
        type: Poe2EventType.ZONE_ENTER,
        occurredAt: '2026-12-11T20:00:00.000Z',
        zoneName: 'Augury',
        zoneId: 'MapAugury',
        areaLevel: 65,
        fingerprint: 'z-1',
      },
      {
        type: Poe2EventType.ZONE_ENTER,
        occurredAt: '2026-12-11T20:05:00.000Z',
        zoneName: 'Убежище у канала',
        zoneId: 'HideoutCanal',
        areaLevel: 65,
        fingerprint: 'z-2',
      },
      {
        type: Poe2EventType.ZONE_ENTER,
        occurredAt: '2026-12-11T20:06:00.000Z',
        zoneName: 'Augury',
        zoneId: 'MapAugury',
        areaLevel: 65,
        fingerprint: 'z-3',
      },
    ])

    const overview = await service.getOverview()
    expect(overview.stats.zonesVisited).toBe(1)
    expect(overview.stats.mapsVisited).toBe(2)
  })

  it('does not hijack empty characterName from DEATH and does not downgrade ascendancy on backfill', async () => {
    const { repo } = createInMemoryRepo()
    const emitter = new DomainEvents()
    const service = new Poe2Service(repo, emitter, () => Date.parse('2026-12-11T21:10:00.000Z'))

    // Чужая смерть до первого LEVEL_UP владельца не должна занимать characterName.
    await service.ingestEvents([
      {
        type: Poe2EventType.DEATH,
        occurredAt: '2026-12-11T19:00:00.000Z',
        characterName: 'RandomTrader',
        zoneName: 'Augury',
        zoneId: 'MapAugury',
        fingerprint: 'trader-death',
      },
    ])
    expect((await service.getOverview()).profile.characterName).toBe('')

    // Владелец апает 70 уровень с актуальным восхождением Deadeye.
    await service.ingestEvents([
      {
        type: Poe2EventType.LEVEL_UP,
        occurredAt: '2026-12-11T21:00:00.000Z',
        characterName: 'Lexot',
        characterClass: 'Deadeye',
        level: 70,
        fingerprint: 'own-70',
      },
    ])

    // Исторический backfill до респека (Pathfinder, ур. 35) не должен откатывать Deadeye.
    await service.ingestEvents([
      {
        type: Poe2EventType.LEVEL_UP,
        occurredAt: '2026-12-11T19:30:00.000Z',
        characterName: 'Lexot',
        characterClass: 'Pathfinder',
        level: 35,
        fingerprint: 'bf-35',
      },
    ])

    const overview = await service.getOverview()
    expect(overview.profile.characterName).toBe('Lexot')
    expect(overview.profile.ascendancy).toBe('deadeye')
    expect(overview.profile.currentLevel).toBe(70)
  })
})

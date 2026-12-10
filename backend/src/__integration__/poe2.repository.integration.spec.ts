import { expect, it } from 'bun:test'
import { Poe2EventType } from '@gmdb/contract'
import { DrizzlePoe2Repository } from '@backend/modules/poe2/repositories/drizzle-poe2.repository'
import { setupIntegrationSuite } from './helpers/suite'
import type { DrizzleService } from '@backend/database/drizzle.service'

setupIntegrationSuite('DrizzlePoe2Repository (integration)', ({ db }) => {
  const repository = new DrizzlePoe2Repository({ db } as unknown as DrizzleService)

  it('inserts events idempotently and returns only newly inserted rows', async () => {
    const first = await repository.insertEvents([
      {
        type: Poe2EventType.ZONE_ENTER,
        occurredAt: '2026-12-11T19:00:00.000Z',
        characterName: null,
        characterClass: null,
        level: null,
        zoneName: 'Берег реки',
        zoneId: 'G1_1',
        areaLevel: 1,
        act: 1,
        fingerprint: 'fp-1',
      },
      {
        type: Poe2EventType.LEVEL_UP,
        occurredAt: '2026-12-11T19:10:00.000Z',
        characterName: 'Lexot',
        characterClass: 'duelist',
        level: 2,
        zoneName: 'Берег реки',
        zoneId: 'G1_1',
        areaLevel: 1,
        act: 1,
        fingerprint: 'fp-2',
      },
    ])
    expect(first).toHaveLength(2)

    const duplicate = await repository.insertEvents([
      {
        type: Poe2EventType.LEVEL_UP,
        occurredAt: '2026-12-11T19:10:00.000Z',
        characterName: 'Lexot',
        characterClass: 'duelist',
        level: 2,
        zoneName: 'Берег реки',
        zoneId: 'G1_1',
        areaLevel: 1,
        act: 1,
        fingerprint: 'fp-2',
      },
    ])
    expect(duplicate).toHaveLength(0)

    const all = await repository.findAllEvents()
    expect(all.map((e) => e.fingerprint)).toEqual(['fp-1', 'fp-2'])
  })

  it('isolates profile settings patches from telemetry patches and resets atomically', async () => {
    await repository.patchProfileTelemetry({
      characterName: 'Lexot',
      characterClass: 'duelist',
      currentLevel: 45,
      currentZone: 'Augury',
      currentZoneId: 'MapAugury',
      currentAreaLevel: 65,
      lastEventAt: '2026-12-11T21:00:00.000Z',
    })

    const afterSettings = await repository.patchProfileSettings({
      buildName: 'Bleed Cyclone',
      buildUrl: 'https://pobb.in/test',
      note: 'Лигостарт',
    })
    expect(afterSettings.buildName).toBe('Bleed Cyclone')
    expect(afterSettings.currentLevel).toBe(45)
    expect(afterSettings.currentZone).toBe('Augury')
    expect(afterSettings.lastEventAt).toBe('2026-12-11T21:00:00.000Z')

    const afterTelemetry = await repository.patchProfileTelemetry({
      currentLevel: 46,
      lastEventAt: '2026-12-11T21:05:00.000Z',
    })
    expect(afterTelemetry.buildName).toBe('Bleed Cyclone')
    expect(afterTelemetry.buildUrl).toBe('https://pobb.in/test')
    expect(afterTelemetry.currentLevel).toBe(46)

    await repository.insertEvents([
      {
        type: Poe2EventType.DEATH,
        occurredAt: '2026-12-11T21:06:00.000Z',
        characterName: 'Lexot',
        characterClass: null,
        level: 46,
        zoneName: 'Augury',
        zoneId: 'MapAugury',
        areaLevel: 65,
        act: null,
        fingerprint: 'fp-death',
      },
    ])

    await repository.resetEventsAndTelemetry()

    expect(await repository.findAllEvents()).toEqual([])
    const afterReset = await repository.findProfile()
    expect(afterReset?.buildName).toBe('Bleed Cyclone')
    expect(afterReset?.currentLevel).toBe(0)
    expect(afterReset?.currentZone).toBeNull()
    expect(afterReset?.lastEventAt).toBeNull()
  })
})

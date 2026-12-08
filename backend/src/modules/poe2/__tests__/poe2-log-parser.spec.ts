import { describe, expect, it } from 'bun:test'
import {
  Poe2EventType,
  createPoe2LogParserState,
  detectPoe2Act,
  isPoe2EndgameZone,
  parsePoe2LogLine,
} from '@gmdb/contract'

const utcParser = {
  parseLocalTimestamp: (y: number, m: number, d: number, h: number, min: number, s: number) =>
    new Date(Date.UTC(y, m - 1, d, h, min, s)),
}

describe('poe2 log parser (RU + EN)', () => {
  it('detects acts 1..6 and endgame maps from technical zoneId', () => {
    expect(detectPoe2Act('G1_town')).toBe(1)
    expect(detectPoe2Act('G5_4')).toBe(5)
    expect(detectPoe2Act('G6_final_boss')).toBe(6)
    expect(detectPoe2Act('C_G3_2')).toBe(3)
    expect(detectPoe2Act('MapAugury')).toBeUndefined()

    expect(isPoe2EndgameZone('MapAugury', 65, 'Augury')).toBe(true)
    expect(isPoe2EndgameZone('G5_4', 66, 'Act 5 Zone')).toBe(false)
    expect(isPoe2EndgameZone('HideoutCanal', 68, 'Убежище у канала')).toBe(false)
  })

  it('parses a mixed RU -> EN session seamlessly', () => {
    const state = createPoe2LogParserState()

    // 1. RU старт: техническая строка + вход в локацию 1 акта
    expect(
      parsePoe2LogLine(
        '2026/12/11 19:01:00 1000 cff945b9 [INFO Client 1234] Generating level 1 area "G1_1" with seed 11111',
        state,
        utcParser,
      ),
    ).toBeNull()

    const ruZone = parsePoe2LogLine(
      '2026/12/11 19:01:02 1002 cff945b9 [INFO Client 1234] : Вы вошли в область Берег реки.',
      state,
      utcParser,
    )
    expect(ruZone).toMatchObject({
      type: Poe2EventType.ZONE_ENTER,
      zoneName: 'Берег реки',
      zoneId: 'G1_1',
      areaLevel: 1,
      act: 1,
    })

    // 2. RU ап уровня
    const ruLevel = parsePoe2LogLine(
      '2026/12/11 19:04:10 2000 cff945b9 [INFO Client 1234] : LexotDuelist (Дуэлянт) теперь 2 уровня.',
      state,
      utcParser,
    )
    expect(ruLevel).toMatchObject({
      type: Poe2EventType.LEVEL_UP,
      characterName: 'LexotDuelist',
      characterClass: 'Дуэлянт',
      level: 2,
      zoneName: 'Берег реки',
      act: 1,
    })

    // 3. RU смерть
    const ruDeath = parsePoe2LogLine(
      '2026/12/11 19:06:12 3000 cff945b9 [INFO Client 1234] : LexotDuelist погиб.',
      state,
      utcParser,
    )
    expect(ruDeath).toMatchObject({
      type: Poe2EventType.DEATH,
      characterName: 'LexotDuelist',
      level: 2,
      zoneName: 'Берег реки',
      areaLevel: 1,
      act: 1,
    })

    // 4. Переключился на EN клиент в эндгейме
    parsePoe2LogLine(
      '2026/12/12 12:00:00 4000 cff945b9 [INFO Client 5678] Generating level 79 area "MapAugury" with seed 99999',
      state,
      utcParser,
    )
    const enZone = parsePoe2LogLine(
      '2026/12/12 12:00:03 4003 cff945b9 [INFO Client 5678] : You have entered Augury.',
      state,
      utcParser,
    )
    expect(enZone).toMatchObject({
      type: Poe2EventType.ZONE_ENTER,
      zoneName: 'Augury',
      zoneId: 'MapAugury',
      areaLevel: 79,
      act: undefined,
    })

    const enLevel = parsePoe2LogLine(
      '2026/12/12 12:05:00 5000 cff945b9 [INFO Client 5678] : LexotDuelist (Duelist) is now level 80',
      state,
      utcParser,
    )
    expect(enLevel).toMatchObject({
      type: Poe2EventType.LEVEL_UP,
      characterName: 'LexotDuelist',
      characterClass: 'Duelist',
      level: 80,
      zoneName: 'Augury',
      areaLevel: 79,
    })

    const enDeath = parsePoe2LogLine(
      '2026/12/12 12:08:00 6000 cff945b9 [INFO Client 5678] : LexotDuelist has been slain.',
      state,
      utcParser,
    )
    expect(enDeath).toMatchObject({
      type: Poe2EventType.DEATH,
      characterName: 'LexotDuelist',
      level: 80,
      zoneName: 'Augury',
      areaLevel: 79,
    })
  })

  it('ignores player chat messages so chat cannot spoof events', () => {
    const state = createPoe2LogParserState()

    expect(
      parsePoe2LogLine(
        '2026/12/11 20:00:00 1000 cff945b9 [INFO Client 1234] #Troll: LexotDuelist has been slain.',
        state,
        utcParser,
      ),
    ).toBeNull()

    expect(
      parsePoe2LogLine(
        '2026/12/11 20:00:05 1005 cff945b9 [INFO Client 1234] @From WhisperGuy: You have entered Mirror Room.',
        state,
        utcParser,
      ),
    ).toBeNull()
  })
})

import { describe, expect, it } from 'bun:test'
import {
  Poe2EventType,
  createPoe2LogParserState,
  detectPoe2Act,
  isPoe2EndgameZone,
  isPoe2HideoutZone,
  isPoe2Live,
  normalizePoe2AscendancyKey,
  normalizePoe2ClassKey,
  parsePoe2LogLine,
  resolvePoe2AscendancyLabel,
} from '@gmdb/contract'

const utcParser = {
  parseLocalTimestamp: (y: number, m: number, d: number, h: number, min: number, s: number) =>
    new Date(Date.UTC(y, m - 1, d, h, min, s)),
}

describe('poe2 log parser (RU + EN)', () => {
  it('detects acts 1..6 and endgame maps from technical zoneId without misclassifying towns', () => {
    expect(detectPoe2Act('G1_town')).toBe(1)
    expect(detectPoe2Act('G5_4')).toBe(5)
    expect(detectPoe2Act('G6_final_boss')).toBe(6)
    expect(detectPoe2Act('C_G3_2')).toBe(3)
    expect(detectPoe2Act('MapAugury')).toBeUndefined()

    expect(isPoe2EndgameZone('MapAugury', 65, 'Augury')).toBe(true)
    expect(isPoe2EndgameZone('G5_4', 66, 'Act 5 Zone')).toBe(false)
    expect(isPoe2EndgameZone('HideoutCanal', 68, 'Убежище у канала')).toBe(false)
    expect(isPoe2EndgameZone('Endgame_Town', 65, 'The Ziggurat Refuge')).toBe(false)
    expect(isPoe2EndgameZone('Endgame_Town', 65, 'Убежище зиккурата')).toBe(false)
    expect(isPoe2HideoutZone('Endgame_Town', 'Убежище зиккурата')).toBe(false)
    expect(isPoe2HideoutZone('Endgame_Town', 'The Ziggurat Refuge')).toBe(false)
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

  it('produces identical death fingerprints regardless of parser zone context', () => {
    const line = '2026/12/11 19:06:12 3000 cff945b9 [INFO Client 1234] : Lexot has been slain.'
    const coldState = createPoe2LogParserState()
    const warmState = createPoe2LogParserState()
    warmState.currentZoneName = 'Augury'

    const cold = parsePoe2LogLine(line, coldState, utcParser)
    const warm = parsePoe2LogLine(line, warmState, utcParser)

    expect(cold?.fingerprint).toBeTruthy()
    expect(cold?.fingerprint).toBe(warm?.fingerprint)
  })

  it('retains pending area metadata across long loading screens (>30s, <=5m)', () => {
    const state = createPoe2LogParserState()
    parsePoe2LogLine(
      '2026/12/11 19:00:00 1000 cff945b9 [INFO Client 1] Generating level 70 area "MapSavannah" with seed 777',
      state,
      utcParser,
    )

    const entered = parsePoe2LogLine(
      '2026/12/11 19:02:00 1120 cff945b9 [INFO Client 1] : You have entered Savannah.',
      state,
      utcParser,
    )
    expect(entered).toMatchObject({
      type: Poe2EventType.ZONE_ENTER,
      zoneId: 'MapSavannah',
      areaLevel: 70,
    })
  })

  it('parses short RU zone/death forms and suicide messages', () => {
    const state = createPoe2LogParserState()

    expect(
      parsePoe2LogLine(
        '2026/12/11 19:01:00 1 cff [INFO Client 1] : Вы вошли в Берег реки.',
        state,
        utcParser,
      ),
    ).toMatchObject({ type: Poe2EventType.ZONE_ENTER, zoneName: 'Берег реки' })

    expect(
      parsePoe2LogLine('2026/12/11 19:02:00 2 cff [INFO Client 1] : Lexot убит.', state, utcParser),
    ).toMatchObject({ type: Poe2EventType.DEATH, characterName: 'Lexot' })

    expect(
      parsePoe2LogLine(
        '2026/12/11 19:03:00 3 cff [INFO Client 1] : Lexot has committed suicide.',
        state,
        utcParser,
      ),
    ).toMatchObject({ type: Poe2EventType.DEATH, characterName: 'Lexot' })

    expect(
      parsePoe2LogLine(
        '2026/12/11 19:04:00 4 cff [INFO Client 1] : Lexot совершил самоубийство.',
        state,
        utcParser,
      ),
    ).toMatchObject({ type: Poe2EventType.DEATH, characterName: 'Lexot' })
  })

  it('distinguishes Ranger base class from Pathfinder ascendancy in RU i18n', () => {
    expect(normalizePoe2ClassKey('Следопыт')).toBe('ranger')
    expect(normalizePoe2AscendancyKey('Следопыт')).toBe('pathfinder')
    expect(resolvePoe2AscendancyLabel('pathfinder', 'en')).toBe('Pathfinder')
    expect(resolvePoe2AscendancyLabel('Следопыт', 'en')).toBe('Pathfinder')
  })

  it('evaluates live window with clock-skew protection', () => {
    const now = Date.parse('2026-12-11T20:00:00.000Z')
    expect(isPoe2Live('2026-12-11T19:45:00.000Z', now)).toBe(true)
    expect(isPoe2Live('2026-12-11T19:39:59.000Z', now)).toBe(false)
    expect(isPoe2Live('2026-12-11T20:03:00.000Z', now)).toBe(true)
    expect(isPoe2Live('2026-12-11T20:30:00.000Z', now)).toBe(false)
    expect(isPoe2Live(null, now)).toBe(false)
    expect(isPoe2Live('invalid', now)).toBe(false)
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

import { Poe2EventType } from './enums'

export interface Poe2ParsedEvent {
  type: Poe2EventType
  occurredAt: string
  characterName?: string | undefined
  characterClass?: string | undefined
  level?: number | undefined
  zoneName?: string | undefined
  zoneId?: string | undefined
  areaLevel?: number | undefined
  act?: number | undefined
  seed?: string | undefined
  fingerprint: string
}

export interface Poe2AreaContext {
  occurredAtMs: number
  zoneId: string
  areaLevel: number
  seed: string
  act: number | undefined
}

export interface Poe2LogParserState {
  pendingArea: Poe2AreaContext | null
  currentZoneName: string | null
  currentZoneId: string | null
  currentAreaLevel: number | null
  currentAct: number | undefined
  currentLevel: number | null
}

export interface Poe2LogParserOptions {
  /** Позволяет детерминированно парсить локальное время `Client.txt` в тестах. */
  parseLocalTimestamp?: (
    year: number,
    month: number,
    day: number,
    hour: number,
    minute: number,
    second: number,
  ) => Date
  /** Если задано, игнорирует `LEVEL_UP` и `DEATH` других персонажей до мутации `state.currentLevel`. */
  characterName?: string | null
}

export function createPoe2LogParserState(): Poe2LogParserState {
  return {
    pendingArea: null,
    currentZoneName: null,
    currentZoneId: null,
    currentAreaLevel: null,
    currentAct: undefined,
    currentLevel: null,
  }
}

const LOG_HEADER_RE =
  /^(\d{4})\/(\d{2})\/(\d{2})\s+(\d{2}):(\d{2}):(\d{2})\s+\d+\s+[0-9a-f]+\s+\[INFO Client \d+\]\s+(.*)$/i

/**
 * Техническая строка движка — пишется на английском при любом языке интерфейса
 * (и RU, и EN). Идёт непосредственно перед `You have entered` / `Вы вошли в область`.
 */
const GENERATING_AREA_RE = /^Generating level (\d+) area "([^"]+)" with seed (\d+)/

/**
 * Системные сообщения игры всегда начинаются с `: ` сразу после `[INFO Client PID]`.
 * Сообщения из чата (`#`, `$`, `@From`, `Ник:`) сюда не попадают.
 */
const SYSTEM_MESSAGE_RE = /^:\s+(.+)$/

const ZONE_ENTER_PATTERNS: readonly RegExp[] = [
  /^You have entered (.+?)\.?$/i,
  /^Вы вошли в (?:(?:область|локацию)\s+)?(.+?)\.?$/i,
]

const LEVEL_UP_PATTERNS: readonly RegExp[] = [
  // EN: "Name (Class) is now level 12" или "Name is now level 12"
  /^(.+?)\s+\(([^)]+)\)\s+is now level\s+(\d+)\.?$/i,
  /^(.+?)\s+is now level\s+(\d+)\.?$/i,
  // RU: "Имя (Класс) теперь 12 уровня." / "достиг(ла) 12 уровня" / "получил(а) 12 уровень"
  /^(.+?)\s+\(([^)]+)\)\s+(?:теперь|достиг(?:ла)?|получил(?:а)?)\s+(\d+)(?:-го)?\s+уровн[яь]\.?$/i,
  /^(.+?)\s+\(([^)]+)\)\s+(?:достиг(?:ла)?|получил(?:а)?)\s+уровн[яь]\s+(\d+)\.?$/i,
  /^(.+?)\s+(?:теперь|достиг(?:ла)?|получил(?:а)?)\s+(\d+)(?:-го)?\s+уровн[яь]\.?$/i,
  /^(.+?)\s+(?:достиг(?:ла)?|получил(?:а)?)\s+уровн[яь]\s+(\d+)\.?$/i,
]

const DEATH_PATTERNS: readonly RegExp[] = [
  /^(.+?)\s+(?:has been slain|has committed suicide)\.?$/i,
  /^(.+?)\s+(?:погиб(?:ла)?|пал(?:а)?(?:\s+в\s+бою)?|(?:был(?:а)?\s+)?убит(?:а)?|совершил(?:а)?\s+самоубийство)\.?$/i,
]

const PENDING_AREA_TTL_MS = 5 * 60_000

/** Считаем игрока «в игре», если последнее событие было не позже 20 минут назад. */
export const POE2_LIVE_WINDOW_MS = 20 * 60 * 1000
/** Допустимый сдвиг часов клиента/сервера при проверке `isLive`. */
export const POE2_CLOCK_SKEW_MS = 5 * 60 * 1000

export function isPoe2Live(lastEventAt: string | null | undefined, nowMs: number): boolean {
  if (!lastEventAt) return false
  const lastMs = Date.parse(lastEventAt)
  if (Number.isNaN(lastMs)) return false
  const diff = nowMs - lastMs
  return diff >= -POE2_CLOCK_SKEW_MS && diff <= POE2_LIVE_WINDOW_MS
}

/**
 * Определяет номер акта кампании (1..6) по техническому ID области PoE 2.
 * В PoE 2 зоны актов имеют префиксы `G1_*`..`G6_*` (а также `C_G1_*` для старого Cruel).
 */
export function detectPoe2Act(zoneId?: string | null): number | undefined {
  if (!zoneId) return undefined

  const match = /^(?:C_)?G([1-6])_/i.exec(zoneId) ?? /^Act([1-6])(?:_|$)/i.exec(zoneId)
  if (!match?.[1]) return undefined

  const act = Number(match[1])
  return act >= 1 && act <= 6 ? act : undefined
}

/** Признак эндгейм-карты (Waystone / Atlas / Pinnacle). */
export function isPoe2EndgameZone(
  zoneId?: string | null,
  areaLevel?: number | null,
  zoneName?: string | null,
): boolean {
  if (isPoe2HideoutZone(zoneId, zoneName)) return false
  if (zoneId && /(?:^|_)town$/i.test(zoneId)) return false
  if (zoneId && /^(?:Map|Endgame|Atlas|Pinnacle|Tower)/i.test(zoneId)) return true
  if (detectPoe2Act(zoneId) !== undefined) return false
  return typeof areaLevel === 'number' && areaLevel >= 65
}

export function isPoe2HideoutZone(zoneId?: string | null, zoneName?: string | null): boolean {
  if (zoneId && /(?:^|_)town$/i.test(zoneId)) return false
  if (zoneId && /hideout/i.test(zoneId)) return true
  if (zoneName && /(?:hideout|убежище)/i.test(zoneName)) return true
  return false
}

function defaultLocalTimestamp(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
): Date {
  return new Date(year, month - 1, day, hour, minute, second)
}

function makeFingerprint(parts: (string | number | undefined | null)[]): string {
  return parts
    .map((part) => (part === undefined || part === null ? '' : String(part).trim()))
    .join('|')
}

/**
 * Разбирает одну строку `Client.txt` с учётом текущего контекста парсера
 * (связывает `Generating level ... area "..."` с последующим входом в локацию и
 * подставляет текущую зону/уровень в события смертей и апов).
 */
export function parsePoe2LogLine(
  rawLine: string,
  state: Poe2LogParserState,
  options: Poe2LogParserOptions = {},
): Poe2ParsedEvent | null {
  const line = rawLine.trim()
  if (!line) return null

  const header = LOG_HEADER_RE.exec(line)
  if (!header) return null

  const year = Number(header[1])
  const month = Number(header[2])
  const day = Number(header[3])
  const hour = Number(header[4])
  const minute = Number(header[5])
  const second = Number(header[6])
  const body = (header[7] ?? '').trim()

  const parseTs = options.parseLocalTimestamp ?? defaultLocalTimestamp
  const date = parseTs(year, month, day, hour, minute, second)
  const occurredAt = date.toISOString()
  const occurredAtMs = date.getTime()

  // 1. Техническая строка генерации локации — кэшируем до строки входа в зону.
  const genMatch = GENERATING_AREA_RE.exec(body)
  if (genMatch) {
    const areaLevel = Number(genMatch[1])
    const zoneId = genMatch[2] ?? ''
    const seed = genMatch[3] ?? ''
    state.pendingArea = {
      occurredAtMs,
      zoneId,
      areaLevel,
      seed,
      act: detectPoe2Act(zoneId),
    }
    return null
  }

  // 2. Системное сообщение после `: `.
  const sysMatch = SYSTEM_MESSAGE_RE.exec(body)
  if (!sysMatch?.[1]) return null
  const message = sysMatch[1].trim()

  // 2a. Вход в локацию (RU / EN).
  for (const pattern of ZONE_ENTER_PATTERNS) {
    const match = pattern.exec(message)
    if (!match?.[1]) continue

    const zoneName = match[1].trim()
    const pending =
      state.pendingArea && occurredAtMs - state.pendingArea.occurredAtMs <= PENDING_AREA_TTL_MS
        ? state.pendingArea
        : null
    state.pendingArea = null

    const zoneId = pending?.zoneId
    const areaLevel = pending?.areaLevel
    const act = pending?.act
    const seed = pending?.seed

    state.currentZoneName = zoneName
    state.currentZoneId = zoneId ?? null
    state.currentAreaLevel = areaLevel ?? null
    state.currentAct = act

    return {
      type: Poe2EventType.ZONE_ENTER,
      occurredAt,
      zoneName,
      zoneId,
      areaLevel,
      act,
      seed,
      level: state.currentLevel ?? undefined,
      fingerprint: makeFingerprint([Poe2EventType.ZONE_ENTER, occurredAt, zoneName, zoneId, seed]),
    }
  }

  const normalizedFilter = options.characterName?.trim().toLowerCase() || null

  // 2b. Получение уровня (RU / EN).
  for (const pattern of LEVEL_UP_PATTERNS) {
    const match = pattern.exec(message)
    if (!match) continue

    const hasClass = match.length >= 4 && match[3] !== undefined
    const characterName = (match[1] ?? '').trim()
    const characterClass = hasClass ? (match[2] ?? '').trim() : undefined
    const level = Number(hasClass ? match[3] : match[2])

    if (!characterName || !Number.isInteger(level) || level < 1 || level > 100) continue
    if (normalizedFilter && characterName.toLowerCase() !== normalizedFilter) return null

    state.currentLevel = level

    return {
      type: Poe2EventType.LEVEL_UP,
      occurredAt,
      characterName,
      characterClass: characterClass || undefined,
      level,
      zoneName: state.currentZoneName ?? undefined,
      zoneId: state.currentZoneId ?? undefined,
      areaLevel: state.currentAreaLevel ?? undefined,
      act: state.currentAct,
      fingerprint: makeFingerprint([Poe2EventType.LEVEL_UP, occurredAt, characterName, level]),
    }
  }

  // 2c. Смерть персонажа (RU / EN).
  for (const pattern of DEATH_PATTERNS) {
    const match = pattern.exec(message)
    if (!match?.[1]) continue

    const characterName = match[1].trim()
    if (!characterName) continue
    if (normalizedFilter && characterName.toLowerCase() !== normalizedFilter) return null

    return {
      type: Poe2EventType.DEATH,
      occurredAt,
      characterName,
      level: state.currentLevel ?? undefined,
      zoneName: state.currentZoneName ?? undefined,
      zoneId: state.currentZoneId ?? undefined,
      areaLevel: state.currentAreaLevel ?? undefined,
      act: state.currentAct,
      fingerprint: makeFingerprint([Poe2EventType.DEATH, occurredAt, characterName]),
    }
  }

  return null
}

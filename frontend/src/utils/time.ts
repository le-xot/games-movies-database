export const UFA_TIME_ZONE = 'Asia/Yekaterinburg'

const MSK_UTC_OFFSET_MINUTES = 180
const MINUTES_PER_DAY = 24 * 60

export function getHourInTimeZone(date: Date): number {
  return Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: UFA_TIME_ZONE,
      hour: 'numeric',
      hourCycle: 'h23',
    }).format(date),
  )
}

export function parseClockTime(raw: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw.trim())
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

/**
 * Приводит свободный 24-часовой ввод (`9:5`, `930`, `0930`, `20`) к `HH:MM`.
 * Возвращает `null`, если часы выходят за 0..23 или минуты за 0..59.
 */
export function normalizeClockTime(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null

  let hours: number
  let minutes: number

  if (trimmed.includes(':')) {
    const match = /^(\d{1,2}):(\d{1,2})$/.exec(trimmed)
    if (!match) return null
    hours = Number(match[1])
    minutes = Number(match[2])
  } else if (/^\d{1,2}$/.test(trimmed)) {
    hours = Number(trimmed)
    minutes = 0
  } else if (/^\d{3,4}$/.test(trimmed)) {
    const padded = trimmed.padStart(4, '0')
    hours = Number(padded.slice(0, 2))
    minutes = Number(padded.slice(2, 4))
  } else {
    return null
  }

  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

/** Сдвигает часы или минуты в 24-часовом формате по кругу, не трогая вторую часть. */
export function stepClockTime(raw: string, part: 'hour' | 'minute', delta: number): string | null {
  const total = parseClockTime(raw)
  if (total === null) return null

  const hours = Math.floor(total / 60)
  const minutes = total % 60

  if (part === 'hour') {
    const nextHours = (((hours + delta) % 24) + 24) % 24
    return `${String(nextHours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
  }

  const nextMinutes = (((minutes + delta) % 60) + 60) % 60
  return `${String(hours).padStart(2, '0')}:${String(nextMinutes).padStart(2, '0')}`
}

export function formatClockTime(totalMinutes: number): string {
  const normalized = ((totalMinutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
  const hours = Math.floor(normalized / 60)
  const minutes = normalized % 60
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

export function getLocalUtcOffsetMinutes(date: Date = new Date()): number {
  const offset = -date.getTimezoneOffset()
  return offset === 0 ? 0 : offset
}

export function getMskOffsetDiffMinutes(date: Date = new Date()): number {
  return getLocalUtcOffsetMinutes(date) - MSK_UTC_OFFSET_MINUTES
}

/** Форматирует смещение в минутах в виде `UTC+5`, `UTC+0`, `UTC-4`, `UTC+5:30`. */
export function formatUtcOffsetMinutes(offsetMinutes: number): string {
  if (offsetMinutes === 0) return 'UTC+0'
  const sign = offsetMinutes > 0 ? '+' : '-'
  const abs = Math.abs(offsetMinutes)
  const hours = Math.floor(abs / 60)
  const minutes = abs % 60
  return minutes === 0
    ? `UTC${sign}${hours}`
    : `UTC${sign}${hours}:${String(minutes).padStart(2, '0')}`
}

/** Разбирает строку смещения вида `UTC+5`, `UTC+0`, `UTC-4`, `UTC+5:30` в минуты. */
export function parseUtcOffsetMinutes(utcOffset: string | null | undefined): number | null {
  if (!utcOffset) return null
  const match = /^UTC([+-])(\d{1,2})(?::(\d{2}))?$/.exec(utcOffset.trim())
  if (!match) return null
  const sign = match[1] === '-' ? -1 : 1
  const hours = Number(match[2])
  const minutes = match[3] ? Number(match[3]) : 0
  if (hours > 14 || minutes > 59) return null
  const total = sign * (hours * 60 + minutes)
  return total === 0 ? 0 : total
}

export function shiftClockTime(raw: string, deltaMinutes: number): string | null {
  const minutes = parseClockTime(raw)
  if (minutes === null) return null
  return formatClockTime(minutes + deltaMinutes)
}

export function mskToLocalClockTime(
  mskTime: string,
  offsetDiffMinutes: number = getMskOffsetDiffMinutes(),
): string | null {
  return shiftClockTime(mskTime, offsetDiffMinutes)
}

export function localToMskClockTime(
  localTime: string,
  offsetDiffMinutes: number = getMskOffsetDiffMinutes(),
): string | null {
  return shiftClockTime(localTime, -offsetDiffMinutes)
}

/**
 * Если время задано в другом часовом поясе, возвращает его эквивалент
 * по местным часам пользователя (например, `14:00 у вас`).
 */
export function formatTimeInLocalHint(
  sourceTime: string,
  sourceOffsetMinutes: number | null,
  localOffsetMinutes: number = getLocalUtcOffsetMinutes(),
): string | null {
  if (sourceOffsetMinutes === null) return null
  const diff = localOffsetMinutes - sourceOffsetMinutes
  if (diff === 0) return null
  const shifted = shiftClockTime(sourceTime, diff)
  return shifted ? `${shifted} у вас` : null
}

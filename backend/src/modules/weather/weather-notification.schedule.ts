const MINUTES_PER_DAY = 24 * 60

export const DEFAULT_WEATHER_SEND_TIME = '08:00'
export const PREPARE_LEAD_MINUTES = 3
export const CATCH_UP_WINDOW_MINUTES = 60

export interface LocalClock {
  /** Локальная дата `YYYY-MM-DD`. */
  date: string
  /** Минута дня `0..1439`. */
  minutesOfDay: number
}

export function parseSendTime(raw: string | null | undefined): number | null {
  if (!raw) return null
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw.trim())
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

export function normalizeSendTime(raw: string | null | undefined): string | null {
  const minutes = parseSendTime(raw)
  if (minutes === null) return null
  const hours = Math.floor(minutes / 60)
  const mins = minutes % 60
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`
}

export function isValidTimeZone(timezone: string): boolean {
  try {
    return Intl.DateTimeFormat('en-US', { timeZone: timezone }).resolvedOptions().timeZone !== ''
  } catch {
    return false
  }
}

/**
 * Локальная дата и минута дня для заданной IANA-таймзоны.
 * Использует `Intl.DateTimeFormat`, поэтому корректно учитывает DST.
 */
export function getLocalClock(now: Date, timezone: string): LocalClock {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '00'

  const year = get('year')
  const month = get('month')
  const day = get('day')
  const hour = Number(get('hour')) % 24
  const minute = Number(get('minute'))

  return {
    date: `${year}-${month}-${day}`,
    minutesOfDay: hour * 60 + minute,
  }
}

/**
 * Форматирует текущее смещение IANA-таймзоны в виде `UTC+5`, `UTC+0`, `UTC-4`, `UTC+5:30`.
 */
export function formatUtcOffset(timezone: string, now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      timeZoneName: 'shortOffset',
    }).formatToParts(now)
    const raw = parts.find((part) => part.type === 'timeZoneName')?.value ?? 'GMT'
    if (raw === 'GMT' || raw === 'UTC') return 'UTC+0'
    return raw.replace(/^GMT/, 'UTC')
  } catch {
    return 'UTC+0'
  }
}

/**
 * Проверяет, нужно ли сейчас прегенерировать прогноз (ровно за `PREPARE_LEAD_MINUTES`
 * до `sendTime`). Считает от `now + lead`, поэтому корректно работает через полночь.
 */
export function getPrepareTargetDate(
  now: Date,
  timezone: string,
  sendTime: string,
  leadMinutes: number = PREPARE_LEAD_MINUTES,
): string | null {
  const sendMinutes = parseSendTime(sendTime)
  if (sendMinutes === null) return null
  const future = getLocalClock(new Date(now.getTime() + leadMinutes * 60_000), timezone)
  return future.minutesOfDay === sendMinutes ? future.date : null
}

/** Проверяет, совпала ли текущая локальная минута с `sendTime`. */
export function getSendTargetDate(now: Date, timezone: string, sendTime: string): string | null {
  const sendMinutes = parseSendTime(sendTime)
  if (sendMinutes === null) return null
  const current = getLocalClock(now, timezone)
  return current.minutesOfDay === sendMinutes ? current.date : null
}

/**
 * Проверяет catch-up окно после рестарта: если `sendTime` прошёл не более
 * `windowMinutes` назад в те же локальные сутки — возвращаем локальную дату.
 */
export function getCatchUpTargetDate(
  now: Date,
  timezone: string,
  sendTime: string,
  windowMinutes: number = CATCH_UP_WINDOW_MINUTES,
): string | null {
  const sendMinutes = parseSendTime(sendTime)
  if (sendMinutes === null) return null
  const current = getLocalClock(now, timezone)
  const end = Math.min(MINUTES_PER_DAY, sendMinutes + windowMinutes)
  return current.minutesOfDay >= sendMinutes && current.minutesOfDay < end ? current.date : null
}

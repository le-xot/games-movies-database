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

export function formatClockTime(totalMinutes: number): string {
  const normalized = ((totalMinutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
  const hours = Math.floor(normalized / 60)
  const minutes = normalized % 60
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

export function getMskOffsetDiffMinutes(date: Date = new Date()): number {
  return -date.getTimezoneOffset() - MSK_UTC_OFFSET_MINUTES
}

/**
 * Если браузер пользователя не в часовом поясе МСК, показывает эквивалент
 * выбранного московского времени по местным часам.
 */
export function formatMskAsLocalHint(
  mskTime: string,
  offsetDiffMinutes: number = getMskOffsetDiffMinutes(),
): string | null {
  if (offsetDiffMinutes === 0) return null
  const minutes = parseClockTime(mskTime)
  if (minutes === null) return null
  return `${formatClockTime(minutes + offsetDiffMinutes)} у вас`
}

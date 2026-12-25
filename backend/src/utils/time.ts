export const MOSCOW_OFFSET_MS = 3 * 60 * 60 * 1000
export const MINUTE_MS = 60 * 1000
export const MINUTES_PER_DAY = 24 * 60
export const DAY_MS = 24 * 60 * MINUTE_MS

export interface ParsedHhMm {
  hours: number
  minutes: number
  totalMinutes: number
}

export function parseHhMm(raw: string | null | undefined): ParsedHhMm | null {
  if (!raw) return null
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw.trim())
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  return { hours, minutes, totalMinutes: hours * 60 + minutes }
}

export function formatHhMm(hours: number, minutes: number): string {
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

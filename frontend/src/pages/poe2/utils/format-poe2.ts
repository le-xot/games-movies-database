import { pluralRu } from '@/utils/plural-ru'

export interface CountdownParts {
  days: number
  hours: number
  minutes: number
  seconds: number
  isPast: boolean
}

export function getCountdownParts(targetIso: string, nowMs: number): CountdownParts {
  const targetMs = Date.parse(targetIso)
  if (Number.isNaN(targetMs) || targetMs <= nowMs) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, isPast: true }
  }

  const totalSeconds = Math.floor((targetMs - nowMs) / 1000)
  const days = Math.floor(totalSeconds / 86_400)
  const hours = Math.floor((totalSeconds % 86_400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60

  return { days, hours, minutes, seconds, isPast: false }
}

export function pad2(value: number): string {
  return String(Math.max(0, Math.trunc(value))).padStart(2, '0')
}

export function formatElapsed(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const secs = safe % 60

  if (hours >= 24) {
    const days = Math.floor(hours / 24)
    const remHours = hours % 24
    return `${days}д ${remHours}ч`
  }
  if (hours > 0) return `${hours}ч ${pad2(minutes)}м`
  if (minutes > 0) return `${minutes}м ${pad2(secs)}с`
  return `${secs}с`
}

export function formatRelativeTime(iso: string, nowMs: number): string {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return ''

  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000))
  if (diffSec < 60) return 'только что'

  const minutes = Math.floor(diffSec / 60)
  if (minutes < 60) {
    return `${minutes} ${pluralRu(minutes, ['минуту', 'минуты', 'минут'])} назад`
  }

  const hours = Math.floor(minutes / 60)
  if (hours < 24) {
    return `${hours} ${pluralRu(hours, ['час', 'часа', 'часов'])} назад`
  }

  const days = Math.floor(hours / 24)
  return `${days} ${pluralRu(days, ['день', 'дня', 'дней'])} назад`
}

const TIME_FORMATTER = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

const TIME_WITH_YEAR_FORMATTER = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

const RELEASE_FORMATTER = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
})

export function formatEventTime(iso: string, currentYear = new Date().getFullYear()): string {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return ''
  const date = new Date(ms)
  return date.getFullYear() === currentYear
    ? TIME_FORMATTER.format(date)
    : TIME_WITH_YEAR_FORMATTER.format(date)
}

export function formatReleaseDate(iso: string): string {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return ''
  return RELEASE_FORMATTER.format(new Date(ms))
}

export function isoToDatetimeLocal(iso: string): string {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return ''
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function datetimeLocalToIso(localValue: string): string | null {
  const trimmed = localValue.trim()
  if (!trimmed) return null
  const ms = Date.parse(trimmed)
  if (Number.isNaN(ms)) return null
  return new Date(ms).toISOString()
}

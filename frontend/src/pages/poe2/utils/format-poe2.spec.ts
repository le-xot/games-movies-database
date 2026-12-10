import { describe, expect, it } from 'bun:test'
import {
  datetimeLocalToIso,
  formatElapsed,
  formatEventTime,
  formatRelativeTime,
  formatReleaseDate,
  getCountdownParts,
  isoToDatetimeLocal,
  pad2,
} from '@/pages/poe2/utils/format-poe2'

describe('format-poe2', () => {
  it('computes countdown parts for future, past, and invalid dates', () => {
    const target = '2026-12-11T19:00:00.000Z'
    const now = Date.parse('2026-12-10T17:58:55.000Z')

    expect(getCountdownParts(target, now)).toEqual({
      days: 1,
      hours: 1,
      minutes: 1,
      seconds: 5,
      isPast: false,
    })

    expect(getCountdownParts(target, Date.parse(target))).toEqual({
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      isPast: true,
    })

    expect(getCountdownParts('not-a-date', now).isPast).toBe(true)
  })

  it('pads two-digit numbers safely', () => {
    expect(pad2(0)).toBe('00')
    expect(pad2(7)).toBe('07')
    expect(pad2(42)).toBe('42')
    expect(pad2(-5)).toBe('00')
  })

  it('formats elapsed duration across seconds, minutes, hours, and days', () => {
    expect(formatElapsed(0)).toBe('0с')
    expect(formatElapsed(45)).toBe('45с')
    expect(formatElapsed(125)).toBe('2м 05с')
    expect(formatElapsed(3665)).toBe('1ч 01м')
    expect(formatElapsed(27 * 3600)).toBe('1д 3ч')
    expect(formatElapsed(-10)).toBe('0с')
  })

  it('formats relative time with Russian pluralization and handles future/invalid dates', () => {
    const now = Date.parse('2026-12-11T20:00:00.000Z')

    expect(formatRelativeTime('2026-12-11T19:59:30.000Z', now)).toBe('только что')
    expect(formatRelativeTime('2026-12-11T20:05:00.000Z', now)).toBe('только что')
    expect(formatRelativeTime('2026-12-11T19:59:00.000Z', now)).toBe('1 минуту назад')
    expect(formatRelativeTime('2026-12-11T19:58:00.000Z', now)).toBe('2 минуты назад')
    expect(formatRelativeTime('2026-12-11T19:55:00.000Z', now)).toBe('5 минут назад')
    expect(formatRelativeTime('2026-12-11T19:00:00.000Z', now)).toBe('1 час назад')
    expect(formatRelativeTime('2026-12-11T18:00:00.000Z', now)).toBe('2 часа назад')
    expect(formatRelativeTime('2026-12-11T15:00:00.000Z', now)).toBe('5 часов назад')
    expect(formatRelativeTime('2026-12-10T20:00:00.000Z', now)).toBe('1 день назад')
    expect(formatRelativeTime('invalid', now)).toBe('')
  })

  it('returns empty string for invalid timestamps and includes year across year boundaries', () => {
    expect(formatEventTime('invalid')).toBe('')
    expect(formatReleaseDate('invalid')).toBe('')
    expect(formatEventTime('2026-12-11T19:00:00.000Z', 2026)).not.toContain('2026')
    expect(formatEventTime('2026-12-11T19:00:00.000Z', 2027)).toContain('2026')
    expect(formatReleaseDate('2026-12-11T19:00:00.000Z').length).toBeGreaterThan(0)
  })

  it('round-trips ISO and datetime-local values safely', () => {
    const iso = '2026-12-11T19:00:00.000Z'
    const local = isoToDatetimeLocal(iso)
    expect(local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    expect(datetimeLocalToIso(local)).toBe(iso)
    expect(isoToDatetimeLocal('invalid')).toBe('')
    expect(datetimeLocalToIso('')).toBeNull()
    expect(datetimeLocalToIso('not-a-date')).toBeNull()
  })
})

import { describe, expect, it } from 'bun:test'
import {
  formatClockTime,
  formatMskAsLocalHint,
  normalizeClockTime,
  parseClockTime,
  stepClockTime,
} from './time'

describe('parseClockTime', () => {
  it('parses valid HH:MM values into minutes', () => {
    expect(parseClockTime('00:00')).toBe(0)
    expect(parseClockTime('09:30')).toBe(570)
    expect(parseClockTime('23:59')).toBe(1439)
  })

  it('rejects invalid values', () => {
    expect(parseClockTime('')).toBeNull()
    expect(parseClockTime('24:00')).toBeNull()
    expect(parseClockTime('9:30')).toBeNull()
    expect(parseClockTime('12:60')).toBeNull()
  })
})

describe('formatClockTime', () => {
  it('formats minutes and wraps across midnight', () => {
    expect(formatClockTime(0)).toBe('00:00')
    expect(formatClockTime(720)).toBe('12:00')
    expect(formatClockTime(1500)).toBe('01:00')
    expect(formatClockTime(-60)).toBe('23:00')
  })
})

describe('formatMskAsLocalHint', () => {
  it('returns null when user is in MSK', () => {
    expect(formatMskAsLocalHint('12:00', 0)).toBeNull()
  })

  it('converts MSK time to positive and negative offsets', () => {
    expect(formatMskAsLocalHint('12:00', 120)).toBe('14:00 у вас')
    expect(formatMskAsLocalHint('23:00', 120)).toBe('01:00 у вас')
    expect(formatMskAsLocalHint('01:00', -120)).toBe('23:00 у вас')
  })

  it('returns null for invalid time input', () => {
    expect(formatMskAsLocalHint('', 120)).toBeNull()
    expect(formatMskAsLocalHint('bad', 120)).toBeNull()
  })
})

describe('normalizeClockTime', () => {
  it('normalizes flexible 24-hour inputs to HH:MM', () => {
    expect(normalizeClockTime('09:30')).toBe('09:30')
    expect(normalizeClockTime('9:5')).toBe('09:05')
    expect(normalizeClockTime('930')).toBe('09:30')
    expect(normalizeClockTime('2000')).toBe('20:00')
    expect(normalizeClockTime('9')).toBe('09:00')
    expect(normalizeClockTime('0')).toBe('00:00')
  })

  it('rejects out-of-range or malformed values', () => {
    expect(normalizeClockTime('')).toBeNull()
    expect(normalizeClockTime('24:00')).toBeNull()
    expect(normalizeClockTime('12:60')).toBeNull()
    expect(normalizeClockTime('25')).toBeNull()
    expect(normalizeClockTime('12:34:56')).toBeNull()
    expect(normalizeClockTime('abc')).toBeNull()
  })
})

describe('stepClockTime', () => {
  it('wraps hours and minutes independently', () => {
    expect(stepClockTime('23:45', 'hour', 1)).toBe('00:45')
    expect(stepClockTime('00:15', 'hour', -1)).toBe('23:15')
    expect(stepClockTime('12:55', 'minute', 5)).toBe('12:00')
    expect(stepClockTime('12:00', 'minute', -5)).toBe('12:55')
  })

  it('returns null on invalid time', () => {
    expect(stepClockTime('bad', 'hour', 1)).toBeNull()
  })
})

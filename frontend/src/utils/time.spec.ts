import { describe, expect, it } from 'bun:test'
import { formatClockTime, formatMskAsLocalHint, parseClockTime } from './time'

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

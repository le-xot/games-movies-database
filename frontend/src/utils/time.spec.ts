import { describe, expect, it } from 'bun:test'
import {
  formatClockTime,
  formatTimeInLocalHint,
  formatUtcOffsetMinutes,
  localToMskClockTime,
  mskToLocalClockTime,
  normalizeClockTime,
  parseClockTime,
  parseUtcOffsetMinutes,
  shiftClockTime,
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

describe('formatUtcOffsetMinutes', () => {
  it('formats integer, zero, negative and fractional offsets', () => {
    expect(formatUtcOffsetMinutes(0)).toBe('UTC+0')
    expect(formatUtcOffsetMinutes(180)).toBe('UTC+3')
    expect(formatUtcOffsetMinutes(300)).toBe('UTC+5')
    expect(formatUtcOffsetMinutes(-240)).toBe('UTC-4')
    expect(formatUtcOffsetMinutes(330)).toBe('UTC+5:30')
    expect(formatUtcOffsetMinutes(-210)).toBe('UTC-3:30')
  })
})

describe('parseUtcOffsetMinutes', () => {
  it('parses valid UTC offset strings', () => {
    expect(parseUtcOffsetMinutes('UTC+0')).toBe(0)
    expect(parseUtcOffsetMinutes('UTC-0')).toBe(0)
    expect(parseUtcOffsetMinutes('UTC+5')).toBe(300)
    expect(parseUtcOffsetMinutes('UTC-4')).toBe(-240)
    expect(parseUtcOffsetMinutes('UTC+5:30')).toBe(330)
    expect(parseUtcOffsetMinutes('UTC-3:30')).toBe(-210)
  })

  it('rejects malformed or out-of-range strings', () => {
    expect(parseUtcOffsetMinutes(null)).toBeNull()
    expect(parseUtcOffsetMinutes(undefined)).toBeNull()
    expect(parseUtcOffsetMinutes('')).toBeNull()
    expect(parseUtcOffsetMinutes('GMT+5')).toBeNull()
    expect(parseUtcOffsetMinutes('UTC+15')).toBeNull()
    expect(parseUtcOffsetMinutes('UTC+5:60')).toBeNull()
  })
})

describe('shiftClockTime / MSK <-> local conversion', () => {
  it('converts between MSK and local time across midnight and round-trips', () => {
    expect(shiftClockTime('12:00', 120)).toBe('14:00')
    expect(mskToLocalClockTime('12:00', 120)).toBe('14:00')
    expect(mskToLocalClockTime('23:00', 120)).toBe('01:00')
    expect(mskToLocalClockTime('01:00', -120)).toBe('23:00')
    expect(localToMskClockTime('14:00', 120)).toBe('12:00')
    expect(localToMskClockTime('01:00', 120)).toBe('23:00')
    expect(localToMskClockTime('23:00', -120)).toBe('01:00')

    for (const diff of [-300, -120, 0, 120, 150, 360]) {
      for (const sample of ['00:00', '01:30', '12:00', '20:00', '23:45']) {
        const local = mskToLocalClockTime(sample, diff)
        expect(local).not.toBeNull()
        expect(localToMskClockTime(local!, diff)).toBe(sample)
      }
    }
  })

  it('returns null for invalid time input', () => {
    expect(mskToLocalClockTime('', 120)).toBeNull()
    expect(localToMskClockTime('bad', 120)).toBeNull()
  })
})

describe('formatTimeInLocalHint', () => {
  it('returns null when source timezone matches local timezone or is missing', () => {
    expect(formatTimeInLocalHint('12:00', 300, 300)).toBeNull()
    expect(formatTimeInLocalHint('12:00', null, 300)).toBeNull()
  })

  it('converts time from another timezone to local hint', () => {
    expect(formatTimeInLocalHint('12:00', 180, 300)).toBe('14:00 у вас')
    expect(formatTimeInLocalHint('23:00', 180, 300)).toBe('01:00 у вас')
    expect(formatTimeInLocalHint('01:00', 300, 180)).toBe('23:00 у вас')
  })

  it('returns null for invalid time input', () => {
    expect(formatTimeInLocalHint('', 180, 300)).toBeNull()
    expect(formatTimeInLocalHint('bad', 180, 300)).toBeNull()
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

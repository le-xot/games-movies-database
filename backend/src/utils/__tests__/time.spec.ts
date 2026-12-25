import { describe, expect, it } from 'bun:test'
import { formatHhMm, parseHhMm } from '../time'

describe('time helpers', () => {
  it('parses valid HH:MM strings and trims whitespace', () => {
    expect(parseHhMm('08:30')).toEqual({ hours: 8, minutes: 30, totalMinutes: 510 })
    expect(parseHhMm(' 23:59 ')).toEqual({ hours: 23, minutes: 59, totalMinutes: 1439 })
    expect(parseHhMm('00:00')).toEqual({ hours: 0, minutes: 0, totalMinutes: 0 })
  })

  it('rejects invalid HH:MM strings', () => {
    expect(parseHhMm(null)).toBeNull()
    expect(parseHhMm(undefined)).toBeNull()
    expect(parseHhMm('24:00')).toBeNull()
    expect(parseHhMm('8:30')).toBeNull()
    expect(parseHhMm('12:60')).toBeNull()
  })

  it('formats hours and minutes with leading zeros', () => {
    expect(formatHhMm(8, 5)).toBe('08:05')
    expect(formatHhMm(23, 59)).toBe('23:59')
  })
})

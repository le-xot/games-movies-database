import { describe, expect, it, mock } from 'bun:test'
import {
  DEFAULT_SLOTS,
  formatSlotTime,
  minutesToSlotTime,
  moscowMinutesOfDay,
  parseSlotTime,
  pickCatchUpSlot,
  resolveSlots,
  resolveUserSlots,
  slotTimeToMinutes,
} from '@backend/modules/wordle/wordle-notification.schedule'

describe('parseSlotTime', () => {
  it('parses valid times', () => {
    expect(parseSlotTime('09:05')).toEqual({ hours: 9, minutes: 5 })
    expect(parseSlotTime('23:59')).toEqual({ hours: 23, minutes: 59 })
  })

  it('rejects invalid values', () => {
    expect(parseSlotTime('24:00')).toBeNull()
    expect(parseSlotTime('9:5')).toBeNull()
    expect(parseSlotTime('12:60')).toBeNull()
    expect(parseSlotTime(null)).toBeNull()
  })
})

describe('resolveSlots', () => {
  it('keeps a valid ordered pair', () => {
    expect(resolveSlots('09:30', '21:15')).toEqual({
      morning: { hours: 9, minutes: 30 },
      evening: { hours: 21, minutes: 15 },
    })
  })

  it('falls back to both defaults on invalid values', () => {
    const warn = mock(() => {})
    expect(resolveSlots('нет', '20:00', warn)).toEqual(DEFAULT_SLOTS)
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('falls back when morning is not before evening', () => {
    const warn = mock(() => {})
    expect(resolveSlots('21:00', '10:00', warn)).toEqual(DEFAULT_SLOTS)
    expect(warn).toHaveBeenCalledTimes(1)
  })
})

describe('resolveUserSlots', () => {
  it('uses defaults when user overrides are null', () => {
    expect(resolveUserSlots(null, null, DEFAULT_SLOTS)).toEqual(DEFAULT_SLOTS)
  })

  it('merges partial overrides with defaults', () => {
    expect(resolveUserSlots('09:30', null, DEFAULT_SLOTS)).toEqual({
      morning: { hours: 9, minutes: 30 },
      evening: { hours: 20, minutes: 0 },
    })
    expect(resolveUserSlots(null, '22:15', DEFAULT_SLOTS)).toEqual({
      morning: { hours: 12, minutes: 0 },
      evening: { hours: 22, minutes: 15 },
    })
  })

  it('falls back to defaults when user times are inverted', () => {
    expect(resolveUserSlots('21:00', '19:00', DEFAULT_SLOTS)).toEqual(DEFAULT_SLOTS)
    expect(resolveUserSlots('21:00', null, DEFAULT_SLOTS)).toEqual(DEFAULT_SLOTS)
  })
})

describe('formatSlotTime & minute conversions', () => {
  it('pads to HH:MM', () => {
    expect(formatSlotTime({ hours: 9, minutes: 5 })).toBe('09:05')
    expect(formatSlotTime({ hours: 20, minutes: 0 })).toBe('20:00')
  })

  it('converts between SlotTime and minutes of day', () => {
    expect(slotTimeToMinutes({ hours: 9, minutes: 30 })).toBe(570)
    expect(minutesToSlotTime(570)).toEqual({ hours: 9, minutes: 30 })
  })

  it('computes Moscow minutes of day', () => {
    expect(moscowMinutesOfDay(new Date('2026-09-20T09:00:00.000Z'))).toBe(12 * 60)
    expect(moscowMinutesOfDay(new Date('2026-09-20T21:15:00.000Z'))).toBe(15)
  })
})

describe('pickCatchUpSlot', () => {
  it('returns null before the morning slot', () => {
    expect(pickCatchUpSlot(new Date('2026-09-20T08:59:00.000Z'), DEFAULT_SLOTS)).toBeNull()
  })

  it('returns morning from 12:00 MSK until the evening slot', () => {
    expect(pickCatchUpSlot(new Date('2026-09-20T09:00:00.000Z'), DEFAULT_SLOTS)).toBe('morning')
    expect(pickCatchUpSlot(new Date('2026-09-20T16:59:00.000Z'), DEFAULT_SLOTS)).toBe('morning')
  })

  it('returns evening from 20:00 to 23:29 MSK', () => {
    expect(pickCatchUpSlot(new Date('2026-09-20T17:00:00.000Z'), DEFAULT_SLOTS)).toBe('evening')
    expect(pickCatchUpSlot(new Date('2026-09-20T20:29:00.000Z'), DEFAULT_SLOTS)).toBe('evening')
  })

  it('returns null from 23:30 MSK until midnight for default evening slot', () => {
    expect(pickCatchUpSlot(new Date('2026-09-20T20:30:00.000Z'), DEFAULT_SLOTS)).toBeNull()
  })

  it('still catches up custom late-night evening slots before midnight', () => {
    const lateSlots = {
      morning: { hours: 12, minutes: 0 },
      evening: { hours: 23, minutes: 40 },
    }
    expect(pickCatchUpSlot(new Date('2026-09-20T20:45:00.000Z'), lateSlots)).toBe('evening') // 23:45 MSK
  })
})

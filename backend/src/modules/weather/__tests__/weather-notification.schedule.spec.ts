import { describe, expect, it } from 'bun:test'
import {
  formatUtcOffset,
  getCatchUpTargetDate,
  getLocalClock,
  getPrepareTargetDate,
  getSendTargetDate,
  normalizeSendTime,
} from '@backend/modules/weather/weather-notification.schedule'

describe('weather-notification.schedule', () => {
  it('validates and normalizes HH:MM sendTime', () => {
    expect(normalizeSendTime('08:30')).toBe('08:30')
    expect(normalizeSendTime(' 00:00 ')).toBe('00:00')
    expect(normalizeSendTime('8:30')).toBeNull()
    expect(normalizeSendTime('24:00')).toBeNull()
    expect(normalizeSendTime('')).toBeNull()
  })

  it('computes local clock and UTC offset per IANA timezone', () => {
    const now = new Date('2026-12-05T03:00:00.000Z') // 08:00 in Asia/Yekaterinburg (UTC+5)
    expect(getLocalClock(now, 'Asia/Yekaterinburg')).toEqual({
      date: '2026-12-05',
      minutesOfDay: 8 * 60,
    })
    expect(formatUtcOffset('Asia/Yekaterinburg', now)).toBe('UTC+5')
    expect(formatUtcOffset('Europe/Moscow', now)).toBe('UTC+3')
  })

  it('triggers prepare 3 minutes ahead including across midnight', () => {
    // 23:57 in UTC+5 -> 3 minutes before 00:00 next day
    const beforeMidnight = new Date('2026-12-05T18:57:00.000Z')
    expect(getPrepareTargetDate(beforeMidnight, 'Asia/Yekaterinburg', '00:00')).toBe('2026-12-06')
    expect(getSendTargetDate(beforeMidnight, 'Asia/Yekaterinburg', '00:00')).toBeNull()

    const exact = new Date('2026-12-05T03:00:00.000Z') // 08:00 UTC+5
    expect(getSendTargetDate(exact, 'Asia/Yekaterinburg', '08:00')).toBe('2026-12-05')
  })

  it('catches up only within 60 minutes after sendTime', () => {
    const after30Min = new Date('2026-12-05T03:30:00.000Z') // 08:30 UTC+5
    expect(getCatchUpTargetDate(after30Min, 'Asia/Yekaterinburg', '08:00')).toBe('2026-12-05')

    const after70Min = new Date('2026-12-05T04:10:00.000Z') // 09:10 UTC+5
    expect(getCatchUpTargetDate(after70Min, 'Asia/Yekaterinburg', '08:00')).toBeNull()
  })
})

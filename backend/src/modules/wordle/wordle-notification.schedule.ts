const MSK_OFFSET_MS = 3 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const MINUTE_MS = 60 * 1000
const MINUTES_PER_DAY = 24 * 60
const EVENING_CATCH_UP_CUTOFF_MINUTES = 23 * 60 + 30
const LATE_EVENING_CATCH_UP_WINDOW_MINUTES = 30

export type SlotName = 'morning' | 'evening'

export interface SlotTime {
  hours: number
  minutes: number
}

export interface Slots {
  morning: SlotTime
  evening: SlotTime
}

export const DEFAULT_SLOTS: Slots = {
  morning: { hours: 12, minutes: 0 },
  evening: { hours: 20, minutes: 0 },
}

export function slotTimeToMinutes(slot: SlotTime): number {
  return slot.hours * 60 + slot.minutes
}

export function minutesToSlotTime(totalMinutes: number): SlotTime {
  const normalized = ((totalMinutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
  return {
    hours: Math.floor(normalized / 60),
    minutes: normalized % 60,
  }
}

export function parseSlotTime(raw: string | null): SlotTime | null {
  if (!raw) return null
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw.trim())
  if (!match) return null
  return { hours: Number(match[1]), minutes: Number(match[2]) }
}

export function resolveSlots(
  morningRaw: string | null,
  eveningRaw: string | null,
  onInvalid?: (message: string) => void,
): Slots {
  const morning = parseSlotTime(morningRaw)
  const evening = parseSlotTime(eveningRaw)
  if (!morning || !evening) {
    onInvalid?.('Invalid WORDLE_NOTIFY_* slot times — falling back to defaults 12:00/20:00')
    return { ...DEFAULT_SLOTS }
  }
  if (slotTimeToMinutes(morning) >= slotTimeToMinutes(evening)) {
    onInvalid?.('Morning slot must be earlier than evening — falling back to defaults 12:00/20:00')
    return { ...DEFAULT_SLOTS }
  }
  return { morning, evening }
}

export function resolveUserSlots(
  morningRaw: string | null,
  eveningRaw: string | null,
  defaults: Slots,
): Slots {
  const morning = parseSlotTime(morningRaw) ?? defaults.morning
  const evening = parseSlotTime(eveningRaw) ?? defaults.evening
  if (slotTimeToMinutes(morning) >= slotTimeToMinutes(evening)) {
    return { ...defaults }
  }
  return { morning, evening }
}

export function formatSlotTime(slot: SlotTime): string {
  return `${String(slot.hours).padStart(2, '0')}:${String(slot.minutes).padStart(2, '0')}`
}

export function moscowMinutesOfDay(now: Date): number {
  const shifted = now.getTime() + MSK_OFFSET_MS
  const msInDay = ((shifted % DAY_MS) + DAY_MS) % DAY_MS
  return Math.floor(msInDay / MINUTE_MS)
}

export function pickCatchUpSlot(now: Date, slots: Slots): SlotName | null {
  const minutes = moscowMinutesOfDay(now)
  const morning = slotTimeToMinutes(slots.morning)
  const evening = slotTimeToMinutes(slots.evening)
  const eveningCutoff = Math.min(
    MINUTES_PER_DAY,
    Math.max(EVENING_CATCH_UP_CUTOFF_MINUTES, evening + LATE_EVENING_CATCH_UP_WINDOW_MINUTES),
  )
  if (minutes >= evening && minutes < eveningCutoff) return 'evening'
  if (minutes >= morning && minutes < evening) return 'morning'
  return null
}

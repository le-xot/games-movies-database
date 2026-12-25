import {
  DAY_MS,
  formatHhMm,
  MINUTE_MS,
  MINUTES_PER_DAY,
  MOSCOW_OFFSET_MS,
  parseHhMm,
} from '@backend/utils/time'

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
  const parsed = parseHhMm(raw)
  return parsed ? { hours: parsed.hours, minutes: parsed.minutes } : null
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
  return formatHhMm(slot.hours, slot.minutes)
}

export function moscowMinutesOfDay(now: Date): number {
  const shifted = now.getTime() + MOSCOW_OFFSET_MS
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

import { RecordStatus } from '@/lib/api'
import { GENRES } from '@/lib/genre-registry'
import {
  GRADE_REPORT_ORDER,
  GRADE_VOCABULARY,
  STATUS_REPORT_ORDER,
  STATUS_VOCABULARY,
} from '@/lib/record-vocabulary'
import type { RecordGenre, RecordGrade } from '@/lib/api'

/** Порядок и подписи жанров — из единого реестра. */
export const GENRE_ORDER: RecordGenre[] = GENRES.map((entry) => entry.genre)

export const GENRE_LABELS: Record<RecordGenre, string> = Object.fromEntries(
  GENRES.map((entry) => [entry.genre, entry.label]),
) as Record<RecordGenre, string>

export const STATUS_ORDER: readonly RecordStatus[] = STATUS_REPORT_ORDER

/** Завершённые/итоговые статусы архива (основная пропорциональная полоса). */
export const ARCHIVE_STATUS_ORDER: readonly RecordStatus[] = [
  RecordStatus.DONE,
  RecordStatus.UNFINISHED,
  RecordStatus.DROP,
]

/** Текущие активные статусы — выносятся отдельно, чтобы не терялись при малой доле. */
export const ACTIVE_STATUS_ORDER: readonly RecordStatus[] = [
  RecordStatus.PROGRESS,
  RecordStatus.QUEUE,
]

export const STATUS_COLORS: Record<RecordStatus, string> = Object.fromEntries(
  Object.entries(STATUS_VOCABULARY).map(([status, entry]) => [status, entry.tone]),
) as Record<RecordStatus, string>

export const GRADE_ORDER: readonly RecordGrade[] = GRADE_REPORT_ORDER

export const GRADE_COLORS: Record<RecordGrade, string> = Object.fromEntries(
  Object.entries(GRADE_VOCABULARY).map(([grade, entry]) => [grade, entry.tone]),
) as Record<RecordGrade, string>

export function toPercent(count: number, total: number): string {
  if (total <= 0) return '0%'
  return `${((count / total) * 100).toFixed(1)}%`
}

export function toWholePercent(count: number, total: number): string {
  if (total <= 0) return '0%'
  return `${Math.round((count / total) * 100)}%`
}

export interface StatusSegment {
  status: RecordStatus
  label: string
  color: string
  count: number
}

export interface GradeComparisonRow {
  grade: RecordGrade
  emoji: string
  label: string
  color: string
  myCount: number
  friendsCount: number
}

export type BreakdownMode = 'friends' | 'grade' | 'status'
export type BreakdownScale = 'abs' | 'pct'

export interface BreakdownCategory {
  key: string
  label: string
  emoji?: string
  color: string
}

export interface GenreBreakdownRow {
  index: number
  genre: RecordGenre
  label: string
  counts: number[]
}

export interface DisplayBreakdownSegment {
  key: string
  label: string
  emoji?: string
  color: string
  count: number
  share: number
  text: string
  ariaLabel: string
}

export interface DisplayBreakdownRow {
  genre: RecordGenre
  label: string
  total: number
  totalShare: string
  barWidth: string
  summaryMetric: string
  segments: DisplayBreakdownSegment[]
}

export interface HoveredBreakdownCell {
  genreLabel: string
  categoryLabel: string
  emoji?: string
  count: number
  rowTotal: number
}

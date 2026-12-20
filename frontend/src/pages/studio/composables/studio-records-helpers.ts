import {
  RecordDirection,
  RecordGenre,
  RecordGrade,
  RecordOrderBy,
  RecordStatus,
  type RecordsStatsDTO,
} from '@/lib/api'
import type { LocationQuery, LocationQueryRaw } from 'vue-router'

export type StudioPresetId = 'active' | 'all' | 'unfinished' | 'done'

export interface StudioPresetEntry {
  id: StudioPresetId
  label: string
  statuses: readonly RecordStatus[] | null
}

export const STUDIO_PRESETS: readonly StudioPresetEntry[] = [
  {
    id: 'active',
    label: 'В работе',
    statuses: [RecordStatus.PROGRESS, RecordStatus.QUEUE],
  },
  {
    id: 'all',
    label: 'Все записи',
    statuses: null,
  },
  {
    id: 'unfinished',
    label: 'Незаконченное',
    statuses: [RecordStatus.UNFINISHED, RecordStatus.DROP],
  },
  {
    id: 'done',
    label: 'Завершено',
    statuses: [RecordStatus.DONE],
  },
]

export const DEFAULT_STUDIO_PRESET: StudioPresetId = 'active'

export type StudioSortId = 'newest' | 'oldest' | 'title-asc' | 'title-desc'

export interface StudioSortEntry {
  id: StudioSortId
  label: string
  orderBy: RecordOrderBy
  direction: RecordDirection
}

export const STUDIO_SORT_OPTIONS: readonly StudioSortEntry[] = [
  {
    id: 'newest',
    label: 'Сначала новые',
    orderBy: RecordOrderBy.id,
    direction: RecordDirection.desc,
  },
  {
    id: 'oldest',
    label: 'Сначала старые',
    orderBy: RecordOrderBy.id,
    direction: RecordDirection.asc,
  },
  {
    id: 'title-asc',
    label: 'По названию А–Я',
    orderBy: RecordOrderBy.title,
    direction: RecordDirection.asc,
  },
  {
    id: 'title-desc',
    label: 'По названию Я–А',
    orderBy: RecordOrderBy.title,
    direction: RecordDirection.desc,
  },
]

export const DEFAULT_STUDIO_SORT: StudioSortId = 'newest'

export const STUDIO_PAGE_SIZES = [25, 50, 100] as const
export type StudioPageSize = (typeof STUDIO_PAGE_SIZES)[number]
export const DEFAULT_STUDIO_PAGE_SIZE: StudioPageSize = 25

export interface StudioRecordsFilterState {
  preset: StudioPresetId | 'custom'
  genre: RecordGenre | null
  statuses: RecordStatus[] | null
  grades: RecordGrade[] | null
  search: string
  sort: StudioSortId
  page: number
  limit: StudioPageSize
}

export type PageRangeItem = number | 'ellipsis'

export function getPresetEntry(preset: StudioPresetId): StudioPresetEntry {
  return STUDIO_PRESETS.find((entry) => entry.id === preset) ?? STUDIO_PRESETS[0]
}

export function getSortEntry(sort: StudioSortId): StudioSortEntry {
  return STUDIO_SORT_OPTIONS.find((entry) => entry.id === sort) ?? STUDIO_SORT_OPTIONS[0]
}

export function detectPreset(statuses: readonly RecordStatus[] | null): StudioPresetId | 'custom' {
  if (!statuses || statuses.length === 0) return 'all'
  const sorted = [...statuses].sort()

  for (const preset of STUDIO_PRESETS) {
    if (!preset.statuses) continue
    const target = [...preset.statuses].sort()
    if (sorted.length === target.length && sorted.every((value, idx) => value === target[idx])) {
      return preset.id
    }
  }

  return 'custom'
}

export function buildPageRange(currentPage: number, totalPages: number): PageRangeItem[] {
  if (totalPages <= 1) return totalPages === 1 ? [1] : []
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1)
  }

  const clamped = Math.min(Math.max(1, currentPage), totalPages)
  const items: PageRangeItem[] = [1]

  const windowStart = Math.max(2, clamped - 1)
  const windowEnd = Math.min(totalPages - 1, clamped + 1)

  if (windowStart > 2) {
    items.push('ellipsis')
  }

  for (let page = windowStart; page <= windowEnd; page += 1) {
    items.push(page)
  }

  if (windowEnd < totalPages - 1) {
    items.push('ellipsis')
  }

  items.push(totalPages)
  return items
}

export type PresetCounts = Record<StudioPresetId, number | null>

export interface GenreCounts {
  total: number | null
  byGenre: Partial<Record<RecordGenre, number>>
}

export function computePresetCounts(stats: RecordsStatsDTO | undefined): PresetCounts {
  if (!stats) {
    return { active: null, all: null, unfinished: null, done: null }
  }

  const byStatus = new Map<RecordStatus, number>()
  for (const entry of stats.byStatus) {
    byStatus.set(entry.status, entry.count)
  }

  const sum = (statuses: readonly RecordStatus[]) =>
    statuses.reduce((acc, status) => acc + (byStatus.get(status) ?? 0), 0)

  return {
    active: sum([RecordStatus.PROGRESS, RecordStatus.QUEUE]),
    all: stats.total,
    unfinished: sum([RecordStatus.UNFINISHED, RecordStatus.DROP]),
    done: sum([RecordStatus.DONE]),
  }
}

export function computeGenreCounts(
  stats: RecordsStatsDTO | undefined,
  statusesFilter: readonly RecordStatus[] | null,
): GenreCounts {
  if (!stats) return { total: null, byGenre: {} }

  if (!statusesFilter || statusesFilter.length === 0) {
    const byGenre: Partial<Record<RecordGenre, number>> = {}
    for (const entry of stats.byGenre) {
      byGenre[entry.genre] = entry.count
    }
    return { total: stats.total, byGenre }
  }

  const allowed = new Set(statusesFilter)
  const byGenre: Partial<Record<RecordGenre, number>> = {}
  let total = 0

  for (const entry of stats.byGenreStatus) {
    if (!allowed.has(entry.status)) continue
    byGenre[entry.genre] = (byGenre[entry.genre] ?? 0) + entry.count
    total += entry.count
  }

  return { total, byGenre }
}

const VALID_GENRES = new Set<string>(Object.values(RecordGenre))
const VALID_STATUSES = new Set<string>(Object.values(RecordStatus))
const VALID_GRADES = new Set<string>(Object.values(RecordGrade))
const VALID_PRESETS = new Set<string>(STUDIO_PRESETS.map((p) => p.id))
const VALID_SORTS = new Set<string>(STUDIO_SORT_OPTIONS.map((s) => s.id))

function firstQueryString(value: LocationQuery[string]): string | null {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    const first = value.find((item): item is string => typeof item === 'string')
    return first ?? null
  }
  return null
}

function queryStringList(value: LocationQuery[string]): string[] {
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
  }
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === 'string')
      .flatMap((part) => part.split(','))
      .map((part) => part.trim())
      .filter(Boolean)
  }
  return []
}

export function parseStudioQuery(query: LocationQuery): StudioRecordsFilterState {
  const rawView = firstQueryString(query.view)
  const rawGenre = firstQueryString(query.genre)
  const rawSort = firstQueryString(query.sort)
  const rawPage = Number(firstQueryString(query.page))
  const rawLimit = Number(firstQueryString(query.limit))
  const search = firstQueryString(query.q) ?? ''

  const genre = rawGenre && VALID_GENRES.has(rawGenre) ? (rawGenre as RecordGenre) : null
  const sort = rawSort && VALID_SORTS.has(rawSort) ? (rawSort as StudioSortId) : DEFAULT_STUDIO_SORT
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1
  const limit = (STUDIO_PAGE_SIZES as readonly number[]).includes(rawLimit)
    ? (rawLimit as StudioPageSize)
    : DEFAULT_STUDIO_PAGE_SIZE

  const parsedGrades = queryStringList(query.grade).filter((item): item is RecordGrade =>
    VALID_GRADES.has(item),
  )
  const grades = parsedGrades.length > 0 ? parsedGrades : null

  const parsedStatuses = queryStringList(query.status).filter((item): item is RecordStatus =>
    VALID_STATUSES.has(item),
  )

  let statuses: RecordStatus[] | null
  if (parsedStatuses.length > 0) {
    statuses = parsedStatuses
  } else if (rawView && VALID_PRESETS.has(rawView)) {
    const presetEntry = getPresetEntry(rawView as StudioPresetId)
    statuses = presetEntry.statuses ? [...presetEntry.statuses] : null
  } else if (search.trim() || genre || grades) {
    statuses = null
  } else {
    const defaultPreset = getPresetEntry(DEFAULT_STUDIO_PRESET)
    statuses = defaultPreset.statuses ? [...defaultPreset.statuses] : null
  }

  return {
    preset: detectPreset(statuses),
    genre,
    statuses,
    grades,
    search,
    sort,
    page,
    limit,
  }
}

export function serializeStudioQuery(state: StudioRecordsFilterState): LocationQueryRaw {
  const query: LocationQueryRaw = {}

  if (state.preset === 'custom' && state.statuses?.length) {
    query.status = state.statuses.join(',')
  } else if (state.preset !== DEFAULT_STUDIO_PRESET && state.preset !== 'custom') {
    query.view = state.preset
  }

  if (state.genre) query.genre = state.genre
  if (state.grades?.length) query.grade = state.grades.join(',')
  if (state.search.trim()) query.q = state.search.trim()
  if (state.sort !== DEFAULT_STUDIO_SORT) query.sort = state.sort
  if (state.page > 1) query.page = String(state.page)
  if (state.limit !== DEFAULT_STUDIO_PAGE_SIZE) query.limit = String(state.limit)

  return query
}

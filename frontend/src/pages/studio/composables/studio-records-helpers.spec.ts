import { describe, expect, it } from 'bun:test'
import { RecordGenre, RecordGrade, RecordStatus, type RecordsStatsDTO } from '@/lib/api'
import {
  buildPageRange,
  computeGenreCounts,
  computePresetCounts,
  detectPreset,
  parseStudioQuery,
  serializeStudioQuery,
} from '@/pages/studio/composables/studio-records-helpers'

const SAMPLE_STATS: RecordsStatsDTO = {
  total: 768,
  byGenre: [
    { genre: RecordGenre.GAME, count: 315 },
    { genre: RecordGenre.MOVIE, count: 251 },
    { genre: RecordGenre.ANIME, count: 121 },
    { genre: RecordGenre.CARTOON, count: 52 },
    { genre: RecordGenre.SERIES, count: 29 },
  ],
  byStatus: [
    { status: RecordStatus.PROGRESS, count: 1 },
    { status: RecordStatus.QUEUE, count: 4 },
    { status: RecordStatus.UNFINISHED, count: 97 },
    { status: RecordStatus.DROP, count: 76 },
    { status: RecordStatus.DONE, count: 590 },
  ],
  byGrade: [],
  byFriendsGrade: [],
  byGenreStatus: [
    { genre: RecordGenre.GAME, status: RecordStatus.PROGRESS, count: 1 },
    { genre: RecordGenre.GAME, status: RecordStatus.QUEUE, count: 2 },
    { genre: RecordGenre.MOVIE, status: RecordStatus.QUEUE, count: 2 },
    { genre: RecordGenre.GAME, status: RecordStatus.DONE, count: 200 },
  ],
  byGenreGrade: [],
  byFriendsGenreGrade: [],
}

describe('buildPageRange', () => {
  it('returns empty for zero pages and all pages when total <= 7', () => {
    expect(buildPageRange(1, 0)).toEqual([])
    expect(buildPageRange(1, 1)).toEqual([1])
    expect(buildPageRange(3, 5)).toEqual([1, 2, 3, 4, 5])
    expect(buildPageRange(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it('adds right ellipsis near the beginning', () => {
    expect(buildPageRange(1, 31)).toEqual([1, 2, 'ellipsis', 31])
    expect(buildPageRange(3, 31)).toEqual([1, 2, 3, 4, 'ellipsis', 31])
  })

  it('adds both ellipses in the middle', () => {
    expect(buildPageRange(15, 31)).toEqual([1, 'ellipsis', 14, 15, 16, 'ellipsis', 31])
  })

  it('adds left ellipsis near the end', () => {
    expect(buildPageRange(31, 31)).toEqual([1, 'ellipsis', 30, 31])
    expect(buildPageRange(29, 31)).toEqual([1, 'ellipsis', 28, 29, 30, 31])
  })
})

describe('preset and genre counts', () => {
  it('aggregates preset counts from stats', () => {
    expect(computePresetCounts(SAMPLE_STATS)).toEqual({
      active: 5,
      all: 768,
      unfinished: 173,
      done: 590,
    })
  })

  it('uses byGenre for all and byGenreStatus for filtered presets', () => {
    const allCounts = computeGenreCounts(SAMPLE_STATS, null)
    expect(allCounts.total).toBe(768)
    expect(allCounts.byGenre[RecordGenre.GAME]).toBe(315)
    expect(allCounts.byGenre[RecordGenre.MOVIE]).toBe(251)

    const activeCounts = computeGenreCounts(SAMPLE_STATS, [
      RecordStatus.PROGRESS,
      RecordStatus.QUEUE,
    ])
    expect(activeCounts.total).toBe(5)
    expect(activeCounts.byGenre[RecordGenre.GAME]).toBe(3)
    expect(activeCounts.byGenre[RecordGenre.MOVIE]).toBe(2)
    expect(activeCounts.byGenre[RecordGenre.ANIME]).toBeUndefined()
  })
})

describe('query parsing and serialization', () => {
  it('defaults to active preset with an empty query string', () => {
    const state = parseStudioQuery({})
    expect(state.preset).toBe('active')
    expect(state.statuses).toEqual([RecordStatus.PROGRESS, RecordStatus.QUEUE])
    expect(state.page).toBe(1)
    expect(state.limit).toBe(25)
    expect(serializeStudioQuery(state)).toEqual({})
  })

  it('switches to all when search or genre is provided without explicit view', () => {
    const state = parseStudioQuery({ q: 'elden' })
    expect(state.preset).toBe('all')
    expect(state.statuses).toBeNull()
    expect(state.search).toBe('elden')
  })

  it('round-trips non-default state cleanly', () => {
    const parsed = parseStudioQuery({
      view: 'unfinished',
      genre: RecordGenre.GAME,
      grade: `${RecordGrade.LIKE},${RecordGrade.RECOMMEND}`,
      sort: 'title-asc',
      page: '4',
      limit: '50',
      q: 'dark',
    })
    expect(parsed.preset).toBe('unfinished')
    expect(parsed.genre).toBe(RecordGenre.GAME)
    expect(parsed.grades).toEqual([RecordGrade.LIKE, RecordGrade.RECOMMEND])
    expect(parsed.sort).toBe('title-asc')
    expect(parsed.page).toBe(4)
    expect(parsed.limit).toBe(50)

    expect(serializeStudioQuery(parsed)).toEqual({
      view: 'unfinished',
      genre: RecordGenre.GAME,
      grade: `${RecordGrade.LIKE},${RecordGrade.RECOMMEND}`,
      sort: 'title-asc',
      page: '4',
      limit: '50',
      q: 'dark',
    })
  })

  it('detects custom status combinations', () => {
    expect(detectPreset([RecordStatus.PROGRESS, RecordStatus.DROP])).toBe('custom')
    expect(detectPreset([RecordStatus.QUEUE, RecordStatus.PROGRESS])).toBe('active')
  })
})

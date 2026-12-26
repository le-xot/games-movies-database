import { describe, expect, it } from 'bun:test'
import { RecordGenre, RecordGrade, RecordStatus } from '@/lib/api'
import {
  ACTIVE_STATUS_ORDER,
  ARCHIVE_STATUS_ORDER,
  STATUS_ORDER,
  toPercent,
  toWholePercent,
} from '@/pages/stats/constants/stats-constants'
import { buildBreakdownRows, buildDisplayBreakdownRows, sumCounts } from './stats-aggregates'

describe('sumCounts', () => {
  it('adds up all counts', () => {
    expect(sumCounts([{ count: 2 }, { count: 5 }])).toBe(7)
    expect(sumCounts([])).toBe(0)
  })
})

describe('buildBreakdownRows', () => {
  const categories = [
    { key: RecordGrade.LIKE, label: 'Понравилось', color: '#2b593f' },
    { key: RecordGrade.DISLIKE, label: 'Не рекомендую', color: '#6e3630' },
  ]

  it('keeps only genres with data, in display order, aligned with categories', () => {
    const rows = buildBreakdownRows(
      [
        { genre: RecordGenre.MOVIE, key: RecordGrade.DISLIKE, count: 1 },
        { genre: RecordGenre.GAME, key: RecordGrade.LIKE, count: 2 },
        { genre: RecordGenre.MOVIE, key: RecordGrade.LIKE, count: 4 },
      ],
      categories,
    )

    expect(rows.map((row) => [row.genre, row.index, row.label, row.counts])).toEqual([
      [RecordGenre.GAME, 0, 'Игры', [2, 0]],
      [RecordGenre.MOVIE, 1, 'Фильмы', [4, 1]],
    ])
  })

  it('returns no rows when nothing has data', () => {
    expect(buildBreakdownRows([], categories)).toEqual([])
  })
})

describe('stats status partition & formatting', () => {
  it('splits STATUS_ORDER into disjoint archive and active groups without omission', () => {
    const combined = [...ARCHIVE_STATUS_ORDER, ...ACTIVE_STATUS_ORDER]
    expect(new Set(combined).size).toBe(combined.length)
    expect(new Set(combined)).toEqual(new Set(STATUS_ORDER))
  })

  it('formats percentages safely on zero and non-zero totals', () => {
    expect(toPercent(0, 0)).toBe('0%')
    expect(toPercent(594, 770)).toBe('77.1%')
    expect(toWholePercent(0, 0)).toBe('0%')
    expect(toWholePercent(97, 313)).toBe('31%')
  })
})

describe('buildDisplayBreakdownRows', () => {
  it('computes segment shares, labels, bar widths, and summary metrics for pct and abs scales', () => {
    const categories = [
      { key: RecordStatus.DONE, label: 'Готово', color: '#2b593f' },
      { key: RecordStatus.DROP, label: 'Дроп', color: '#6e3630' },
    ]
    const rows = [
      { index: 0, genre: RecordGenre.MOVIE, label: 'Фильмы', counts: [8, 2] },
      { index: 1, genre: RecordGenre.GAME, label: 'Игры', counts: [2, 0] },
    ]

    const pct = buildDisplayBreakdownRows(rows, categories, 'status', 'pct')
    expect(pct[0]?.barWidth).toBe('100%')
    expect(pct[0]?.summaryMetric).toBe('80%')
    expect(pct[0]?.segments.map((segment) => segment.text)).toEqual(['80%', '20%'])
    expect(pct[1]?.summaryMetric).toBe('100%')

    const abs = buildDisplayBreakdownRows(rows, categories, 'status', 'abs')
    expect(abs[0]?.barWidth).toBe('100.0%')
    expect(abs[1]?.barWidth).toBe('20.0%')
    expect(abs[0]?.segments.map((segment) => segment.text)).toEqual(['8', '2'])
  })
})

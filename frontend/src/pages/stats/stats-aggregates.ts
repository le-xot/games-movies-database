import { RecordGrade, RecordStatus, type RecordGenre } from '@/lib/api'
import {
  GENRE_LABELS,
  GENRE_ORDER,
  toPercent,
  toWholePercent,
  type BreakdownCategory,
  type BreakdownMode,
  type BreakdownScale,
  type DisplayBreakdownRow,
  type DisplayBreakdownSegment,
  type GenreBreakdownRow,
} from '@/pages/stats/constants/stats-constants'

export interface BreakdownEntry {
  genre: RecordGenre
  key: string
  count: number
}

export function sumCounts(rows: Array<{ count: number }>): number {
  return rows.reduce((sum, row) => sum + row.count, 0)
}

/** Разрез «жанр × категория»: только жанры с данными, индексы подряд, как в GENRE_ORDER. */
export function buildBreakdownRows(
  entries: BreakdownEntry[],
  categories: BreakdownCategory[],
): GenreBreakdownRow[] {
  return GENRE_ORDER.map((genre) => ({
    genre,
    label: GENRE_LABELS[genre],
    counts: categories.map(
      (category) =>
        entries.find((entry) => entry.genre === genre && entry.key === category.key)?.count ?? 0,
    ),
  }))
    .filter((row) => row.counts.some((count) => count > 0))
    .map((row, index) => ({ index, ...row }))
}

function rowTotal(row: GenreBreakdownRow): number {
  return row.counts.reduce((sum, count) => sum + count, 0)
}

function summaryMetric(
  row: GenreBreakdownRow,
  total: number,
  categories: readonly BreakdownCategory[],
  mode: BreakdownMode,
): string {
  if (total === 0) return '—'
  if (mode === 'status') {
    const doneIdx = categories.findIndex((cat) => cat.key === RecordStatus.DONE)
    const done = doneIdx >= 0 ? (row.counts[doneIdx] ?? 0) : 0
    return toWholePercent(done, total)
  }
  const recIdx = categories.findIndex((cat) => cat.key === RecordGrade.RECOMMEND)
  const likeIdx = categories.findIndex((cat) => cat.key === RecordGrade.LIKE)
  const positive =
    (recIdx >= 0 ? (row.counts[recIdx] ?? 0) : 0) + (likeIdx >= 0 ? (row.counts[likeIdx] ?? 0) : 0)
  return toWholePercent(positive, total)
}

export function buildDisplayBreakdownRows(
  rows: readonly GenreBreakdownRow[],
  categories: readonly BreakdownCategory[],
  mode: BreakdownMode,
  scale: BreakdownScale,
): DisplayBreakdownRow[] {
  const grandTotal = rows.reduce((sum, row) => sum + rowTotal(row), 0)
  const maxRowTotal = Math.max(...rows.map((row) => rowTotal(row)), 1)

  return rows.map((row) => {
    const total = rowTotal(row)
    const barWidth =
      scale === 'pct' ? '100%' : `${Math.max((total / maxRowTotal) * 100, 4).toFixed(1)}%`

    const segments: DisplayBreakdownSegment[] =
      total === 0
        ? []
        : categories.flatMap((category, index) => {
            const count = row.counts[index] ?? 0
            if (count === 0) return []
            const share = count / total
            const effectiveShare = scale === 'abs' ? count / maxRowTotal : share
            const text =
              effectiveShare < 0.06
                ? ''
                : scale === 'abs'
                  ? String(count)
                  : toWholePercent(count, total)
            return [
              {
                key: category.key,
                label: category.label,
                emoji: category.emoji,
                color: category.color,
                count,
                share,
                text,
                ariaLabel: `${row.label} · ${category.label}: ${count} (${toPercent(count, total)})`,
              },
            ]
          })

    return {
      genre: row.genre,
      label: row.label,
      total,
      totalShare: toWholePercent(total, grandTotal),
      barWidth,
      summaryMetric: summaryMetric(row, total, categories, mode),
      segments,
    }
  })
}

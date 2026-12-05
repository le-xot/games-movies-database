import { RecordGrade } from './enums'

/** Порядок отображения счётчиков оценок: от лучшей к худшей. */
export const FRIENDS_GRADE_ORDER: readonly RecordGrade[] = [
  RecordGrade.RECOMMEND,
  RecordGrade.LIKE,
  RecordGrade.BEER,
  RecordGrade.DISLIKE,
]

/** Шкала оценок от худшей к лучшей: индекс задаёт числовой вес (0..3). */
export const FRIENDS_GRADE_SCALE: readonly RecordGrade[] = [
  RecordGrade.DISLIKE,
  RecordGrade.BEER,
  RecordGrade.LIKE,
  RecordGrade.RECOMMEND,
]

export type FriendsCounts = Record<RecordGrade, number>

export function emptyFriendsCounts(): FriendsCounts {
  return {
    [RecordGrade.DISLIKE]: 0,
    [RecordGrade.BEER]: 0,
    [RecordGrade.LIKE]: 0,
    [RecordGrade.RECOMMEND]: 0,
  }
}

export function friendsTotal(counts: FriendsCounts): number {
  return FRIENDS_GRADE_SCALE.reduce((sum, grade) => sum + counts[grade], 0)
}

/**
 * Итоговая оценка зрителей: средневзвешенное по шкале `DISLIKE (0) .. RECOMMEND (3)`
 * с округлением половин (`.5`) в большую сторону.
 *
 * Целочисленная форма `Math.floor((sum * 2 + total) / (total * 2))` исключает
 * погрешности float на ровно половинчатых значениях (например, 👎 + 🔥 = 1.5 → 👍).
 */
export function getTopGrade(counts: FriendsCounts): RecordGrade | null {
  let weightedSum = 0
  let total = 0

  for (const [weight, grade] of FRIENDS_GRADE_SCALE.entries()) {
    const count = counts[grade]
    if (count > 0) {
      weightedSum += count * weight
      total += count
    }
  }

  if (total === 0) return null

  const roundedIndex = Math.floor((weightedSum * 2 + total) / (total * 2))
  return FRIENDS_GRADE_SCALE[roundedIndex] ?? null
}

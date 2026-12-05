import { describe, expect, it } from 'bun:test'
import { RecordGrade } from '@/lib/api'
import { emptyFriendsCounts, friendsTotal, getTopGrade } from './friends-rating'

describe('getTopGrade', () => {
  it('returns null when nobody voted', () => {
    expect(getTopGrade(emptyFriendsCounts())).toBeNull()
  })

  it('returns the exact grade when all votes match', () => {
    expect(getTopGrade({ ...emptyFriendsCounts(), [RecordGrade.DISLIKE]: 2 })).toBe(
      RecordGrade.DISLIKE,
    )
    expect(getTopGrade({ ...emptyFriendsCounts(), [RecordGrade.BEER]: 2 })).toBe(RecordGrade.BEER)
    expect(getTopGrade({ ...emptyFriendsCounts(), [RecordGrade.LIKE]: 2 })).toBe(RecordGrade.LIKE)
    expect(getTopGrade({ ...emptyFriendsCounts(), [RecordGrade.RECOMMEND]: 2 })).toBe(
      RecordGrade.RECOMMEND,
    )
  })

  it('averages two grades and rounds halves upward', () => {
    // 👎 (0) + 🔥 (3) = 1.5 → 👍 (2)
    expect(
      getTopGrade({
        ...emptyFriendsCounts(),
        [RecordGrade.DISLIKE]: 1,
        [RecordGrade.RECOMMEND]: 1,
      }),
    ).toBe(RecordGrade.LIKE)

    // 👎 (0) + 👍 (2) = 1.0 → 🍺 (1)
    expect(
      getTopGrade({
        ...emptyFriendsCounts(),
        [RecordGrade.DISLIKE]: 1,
        [RecordGrade.LIKE]: 1,
      }),
    ).toBe(RecordGrade.BEER)

    // 🍺 (1) + 🔥 (3) = 2.0 → 👍 (2)
    expect(
      getTopGrade({
        ...emptyFriendsCounts(),
        [RecordGrade.BEER]: 1,
        [RecordGrade.RECOMMEND]: 1,
      }),
    ).toBe(RecordGrade.LIKE)

    // 🍺 (1) + 👍 (2) = 1.5 → 👍 (2)
    expect(
      getTopGrade({
        ...emptyFriendsCounts(),
        [RecordGrade.BEER]: 1,
        [RecordGrade.LIKE]: 1,
      }),
    ).toBe(RecordGrade.LIKE)

    // 👎 (0) + 🍺 (1) = 0.5 → 🍺 (1)
    expect(
      getTopGrade({
        ...emptyFriendsCounts(),
        [RecordGrade.DISLIKE]: 1,
        [RecordGrade.BEER]: 1,
      }),
    ).toBe(RecordGrade.BEER)

    // 👍 (2) + 🔥 (3) = 2.5 → 🔥 (3)
    expect(
      getTopGrade({
        ...emptyFriendsCounts(),
        [RecordGrade.LIKE]: 1,
        [RecordGrade.RECOMMEND]: 1,
      }),
    ).toBe(RecordGrade.RECOMMEND)
  })

  it('computes weighted average for uneven distributions', () => {
    // (1*3 + 2*1) / 4 = 1.25 → 🍺 (1)
    expect(
      getTopGrade({ ...emptyFriendsCounts(), [RecordGrade.BEER]: 3, [RecordGrade.LIKE]: 1 }),
    ).toBe(RecordGrade.BEER)

    // (0*2 + 3*1) / 3 = 1.0 → 🍺 (1)
    expect(
      getTopGrade({
        ...emptyFriendsCounts(),
        [RecordGrade.DISLIKE]: 2,
        [RecordGrade.RECOMMEND]: 1,
      }),
    ).toBe(RecordGrade.BEER)

    // (0*4 + 2*1) / 5 = 0.4 → 👎 (0)
    expect(
      getTopGrade({ ...emptyFriendsCounts(), [RecordGrade.DISLIKE]: 4, [RecordGrade.LIKE]: 1 }),
    ).toBe(RecordGrade.DISLIKE)

    // (0*3 + 2*1) / 4 = 0.5 → 🍺 (1)
    expect(
      getTopGrade({ ...emptyFriendsCounts(), [RecordGrade.DISLIKE]: 3, [RecordGrade.LIKE]: 1 }),
    ).toBe(RecordGrade.BEER)

    // (0*2 + 1*2 + 2*2 + 3*2) / 8 = 1.5 → 👍 (2)
    expect(
      getTopGrade({
        [RecordGrade.DISLIKE]: 2,
        [RecordGrade.BEER]: 2,
        [RecordGrade.LIKE]: 2,
        [RecordGrade.RECOMMEND]: 2,
      }),
    ).toBe(RecordGrade.LIKE)
  })
})

describe('friendsTotal', () => {
  it('sums all counters', () => {
    expect(
      friendsTotal({
        [RecordGrade.DISLIKE]: 1,
        [RecordGrade.BEER]: 2,
        [RecordGrade.LIKE]: 3,
        [RecordGrade.RECOMMEND]: 4,
      }),
    ).toBe(10)
  })

  it('is zero for empty counts', () => {
    expect(friendsTotal(emptyFriendsCounts())).toBe(0)
  })
})

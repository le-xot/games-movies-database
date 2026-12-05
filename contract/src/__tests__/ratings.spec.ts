import { describe, expect, it } from 'bun:test'
import { RecordGrade, emptyFriendsCounts, friendsTotal, getTopGrade } from '@gmdb/contract'

describe('ratings aggregation (contract)', () => {
  it('returns null when there are no votes', () => {
    expect(getTopGrade(emptyFriendsCounts())).toBeNull()
    expect(friendsTotal(emptyFriendsCounts())).toBe(0)
  })

  it('averages grades on 0..3 scale with half-up rounding', () => {
    expect(
      getTopGrade({
        ...emptyFriendsCounts(),
        [RecordGrade.DISLIKE]: 1,
        [RecordGrade.RECOMMEND]: 1,
      }),
    ).toBe(RecordGrade.LIKE)

    expect(
      getTopGrade({
        ...emptyFriendsCounts(),
        [RecordGrade.DISLIKE]: 1,
        [RecordGrade.LIKE]: 1,
      }),
    ).toBe(RecordGrade.BEER)

    expect(
      getTopGrade({
        ...emptyFriendsCounts(),
        [RecordGrade.BEER]: 1,
        [RecordGrade.RECOMMEND]: 1,
      }),
    ).toBe(RecordGrade.LIKE)

    expect(
      getTopGrade({
        ...emptyFriendsCounts(),
        [RecordGrade.BEER]: 1,
        [RecordGrade.LIKE]: 1,
      }),
    ).toBe(RecordGrade.LIKE)

    expect(
      getTopGrade({
        ...emptyFriendsCounts(),
        [RecordGrade.DISLIKE]: 1,
        [RecordGrade.BEER]: 1,
      }),
    ).toBe(RecordGrade.BEER)

    expect(
      getTopGrade({
        ...emptyFriendsCounts(),
        [RecordGrade.LIKE]: 1,
        [RecordGrade.RECOMMEND]: 1,
      }),
    ).toBe(RecordGrade.RECOMMEND)
  })

  it('rounds near-half weighted averages correctly', () => {
    expect(
      getTopGrade({ ...emptyFriendsCounts(), [RecordGrade.DISLIKE]: 4, [RecordGrade.LIKE]: 1 }),
    ).toBe(RecordGrade.DISLIKE)

    expect(
      getTopGrade({ ...emptyFriendsCounts(), [RecordGrade.DISLIKE]: 3, [RecordGrade.LIKE]: 1 }),
    ).toBe(RecordGrade.BEER)

    expect(
      getTopGrade({ ...emptyFriendsCounts(), [RecordGrade.BEER]: 1, [RecordGrade.RECOMMEND]: 2 }),
    ).toBe(RecordGrade.LIKE)

    expect(
      getTopGrade({ ...emptyFriendsCounts(), [RecordGrade.LIKE]: 1, [RecordGrade.RECOMMEND]: 2 }),
    ).toBe(RecordGrade.RECOMMEND)
  })
})

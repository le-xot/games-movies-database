import { describe, expect, it } from 'bun:test'
import { RecordGrade } from '@backend/enums'
import { emptyFriendsCounts, getTopGrade } from '../entities/rating-domain.entity'

describe('getTopGrade', () => {
  it('returns null when counts are empty', () => {
    expect(getTopGrade(emptyFriendsCounts())).toBeNull()
  })

  it('averages grades with half-up rounding', () => {
    expect(
      getTopGrade({
        ...emptyFriendsCounts(),
        [RecordGrade.DISLIKE]: 1,
        [RecordGrade.RECOMMEND]: 1,
      }),
    ).toBe(RecordGrade.LIKE)

    expect(
      getTopGrade({ ...emptyFriendsCounts(), [RecordGrade.DISLIKE]: 1, [RecordGrade.LIKE]: 1 }),
    ).toBe(RecordGrade.BEER)

    expect(
      getTopGrade({ ...emptyFriendsCounts(), [RecordGrade.BEER]: 1, [RecordGrade.RECOMMEND]: 1 }),
    ).toBe(RecordGrade.LIKE)

    expect(
      getTopGrade({ ...emptyFriendsCounts(), [RecordGrade.BEER]: 1, [RecordGrade.LIKE]: 1 }),
    ).toBe(RecordGrade.LIKE)
  })
})

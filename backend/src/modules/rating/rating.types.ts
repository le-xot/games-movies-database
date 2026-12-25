import type { FriendsCounts, RecordGrade } from '@gmdb/contract'
import type { SelectRow } from '@gmdb/database'

export {
  FRIENDS_GRADE_ORDER,
  FRIENDS_GRADE_SCALE,
  emptyFriendsCounts,
  friendsTotal,
  getTopGrade,
  type FriendsCounts,
} from '@gmdb/contract'

export type RatingDomain = SelectRow<'recordRatings'>

export interface FriendsAggregate {
  counts: FriendsCounts
  total: number
  top: RecordGrade | null
}

/** Friends view attached to record reads: public aggregate + own vote. */
export interface RecordFriendsView {
  friendsCounts: FriendsCounts
  friendsTotal: number
  friendsTop: RecordGrade | null
  myGrade: RecordGrade | null
}

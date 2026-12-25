import type { RecordFriendsView } from '@backend/modules/rating/rating.types'
import type { RecordGenre, RecordGrade, RecordStatus, RecordType } from '@gmdb/contract'
import type { SelectRow } from '@gmdb/database'

export interface CreateRecordFromLinkInput {
  link: string
  status?: RecordStatus | undefined
  type?: RecordType | undefined
}

export interface CreateRecordData {
  title: string
  posterUrl: string
  genre?: RecordGenre | undefined
  link: string
  status?: RecordStatus | undefined
  type?: RecordType | undefined
  grade?: RecordGrade | null | undefined
  extra?: Record<string, unknown> | null | undefined
  userId?: string | undefined
}

export interface UpdateRecordData {
  title?: string | undefined
  posterUrl?: string | undefined
  genre?: RecordGenre | undefined
  status?: RecordStatus | undefined
  type?: RecordType | undefined
  grade?: RecordGrade | null | undefined
  episode?: string | undefined
}

export type RecordDomain = SelectRow<'records'>

/** Record row plus the relations loaded by record queries. */
export type RecordWithRelations = RecordDomain & {
  suggestionOwnership?: {
    id: number
    recordId: number
    userId: string
    createdAt: string
    user?: SelectRow<'users'>
  } | null
  likes?: Array<SelectRow<'likes'> & { user?: SelectRow<'users'> }>
}

/** Record row with the friends rating view attached (public aggregate + own vote). */
export type RecordWithFriends = RecordWithRelations & RecordFriendsView

export interface RecordFilterOptions {
  search?: string | undefined
  status?: RecordStatus[] | undefined
  type?: RecordType | undefined
  grade?: RecordGrade[] | undefined
  genre?: RecordGenre | undefined
}

export interface RecordSortOptions {
  orderBy?: 'title' | 'id' | undefined
  direction?: 'asc' | 'desc' | undefined
}

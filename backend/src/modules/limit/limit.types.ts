import type { LimitType } from '@gmdb/contract'
import type { SelectRow } from '@gmdb/database'

export type LimitDomain = SelectRow<'limits'>

export interface ChangeLimitInput {
  name: LimitType
  quantity: number
}

export interface LimitSnapshot {
  name: LimitType
  quantity: number
}

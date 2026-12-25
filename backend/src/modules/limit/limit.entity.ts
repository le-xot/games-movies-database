import type { LimitType } from '@gmdb/contract'

/** Входные данные изменения лимита. */
export interface ChangeLimitInput {
  name: LimitType
  quantity: number
}

/** Текущее значение лимита. */
export interface LimitSnapshot {
  name: LimitType
  quantity: number
}

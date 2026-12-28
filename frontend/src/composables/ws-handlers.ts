import {
  ACCOUNT_CONNECTIONS_QUERY_KEY,
  FRIENDS_QUERY_KEY,
  OWNER_QUERY_KEY,
  PRINTS_DETAIL_QUERY_KEY,
  PRINTS_FOLDERS_QUERY_KEY,
  PRINTS_LIST_QUERY_KEY,
  STATS_QUERY_KEY,
  STUDIO_RECORDS_QUERY_KEY,
  STUDIO_USERS_QUERY_KEY,
  SUGGESTION_QUERY_KEY,
  USER_QUERY_KEY,
  USER_RATINGS_QUERY_KEY,
  WORDLE_LEADERBOARD_KEY,
} from '@/composables/query-keys'
import { GENRES } from '@/lib/genre-registry'
import type { CoalescerKey } from '@/composables/websocket-resync'

export interface WsHandlerDeps {
  /** Инвалидировать группу кэша по её префиксу. */
  invalidate: (key: string[]) => void
}

const STATIC_HANDLERS = {
  user: () => USER_QUERY_KEY,
  suggestions: () => SUGGESTION_QUERY_KEY,
  stats: () => STATS_QUERY_KEY,
  owner: () => OWNER_QUERY_KEY,
  wordle: () => WORDLE_LEADERBOARD_KEY,
  friends: () => FRIENDS_QUERY_KEY,
  'user-ratings': () => USER_RATINGS_QUERY_KEY,
  'studio-records': () => STUDIO_RECORDS_QUERY_KEY,
  'studio-users': () => STUDIO_USERS_QUERY_KEY,
  'account-connections': () => ACCOUNT_CONNECTIONS_QUERY_KEY,
  'prints-folders': () => PRINTS_FOLDERS_QUERY_KEY,
  'prints-list': () => PRINTS_LIST_QUERY_KEY,
  'prints-detail': () => PRINTS_DETAIL_QUERY_KEY,
} as const

/**
 * Обработчики инвалидации по группам кэша. Жанровые группы берутся из реестра
 * жанров, поэтому новый жанр не требует правки сокета. Полнота покрытия
 * проверяется тестом `ws-handlers.spec.ts`.
 */
export function buildWsHandlers(deps: WsHandlerDeps): Record<CoalescerKey, () => void> {
  const handlers: Record<string, () => void> = {}

  for (const [key, queryKey] of Object.entries(STATIC_HANDLERS)) {
    handlers[key] = () => deps.invalidate([queryKey()])
  }

  for (const entry of GENRES) {
    handlers[`records:${entry.genre}`] = () => deps.invalidate([entry.queryKey])
  }

  return handlers
}

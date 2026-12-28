import { useMutation, useQuery, useQueryCache } from '@pinia/colada'
import { computed, toValue } from 'vue'
import { toast } from 'vue-sonner'
import {
  ACCOUNT_CONNECTIONS_QUERY_KEY,
  ACCOUNT_MERGE_PENDING_QUERY_KEY,
  COCKTAIL_BAR_KEY,
  FRIENDS_QUERY_KEY,
  RECORDS_QUERY_KEYS,
  SUGGESTION_QUERY_KEY,
  USER_RATINGS_QUERY_KEY,
  WEATHER_NOTIFICATION_QUERY_KEY,
  WORDLE_LEADERBOARD_KEY,
  WORDLE_NOTIFICATION_QUERY_KEY,
  WORDLE_PRACTICE_KEY,
  WORDLE_STATE_KEY,
  WORDLE_STATS_KEY,
} from '@/composables/query-keys'
import { assertOk, unwrap } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { useUser } from '@/stores/use-user'
import { parseApiError } from '@/utils/api-error'
import { pluralRu } from '@/utils/plural-ru'
import type { ConfirmSelfMergeResult, PendingAccountMerge } from '@/lib/api'
import type { MaybeRefOrGetter } from 'vue'

export interface UseAccountMergeOptions {
  enabled?: MaybeRefOrGetter<boolean>
}

export function formatMergeResultSummary(result: ConfirmSelfMergeResult['result']): string {
  const parts: string[] = []
  if (result.accountsMoved > 0) {
    parts.push(
      `${result.accountsMoved} ${pluralRu(result.accountsMoved, ['сервис входа', 'сервиса входа', 'сервисов входа'])}`,
    )
  }
  if (result.ratingsMoved > 0) {
    parts.push(
      `${result.ratingsMoved} ${pluralRu(result.ratingsMoved, ['оценка', 'оценки', 'оценок'])}`,
    )
  }
  if (result.likesMoved > 0) {
    parts.push(`${result.likesMoved} ${pluralRu(result.likesMoved, ['лайк', 'лайка', 'лайков'])}`)
  }
  if (result.suggestionsMoved > 0) {
    parts.push(
      `${result.suggestionsMoved} ${pluralRu(result.suggestionsMoved, ['совет', 'совета', 'советов'])}`,
    )
  }
  if (result.wordleGamesMoved > 0) {
    parts.push(
      `${result.wordleGamesMoved} ${pluralRu(result.wordleGamesMoved, ['игра Вордли', 'игры Вордли', 'игр Вордли'])}`,
    )
  }

  return parts.length > 0 ? `Перенесено: ${parts.join(', ')}.` : 'Аккаунты успешно объединены.'
}

export function useAccountMerge(options: UseAccountMergeOptions = {}) {
  const api = useApi()
  const queryCache = useQueryCache()
  const userStore = useUser()

  const userKeySegment = () => userStore.currentUserId ?? 'guest'
  const pendingQueryKey = () => [ACCOUNT_MERGE_PENDING_QUERY_KEY, userKeySegment()] as const

  const {
    data: pendingData,
    isLoading: isPendingLoading,
    isPending: isPendingStatus,
    error: pendingError,
    refetch: refetchPending,
  } = useQuery<{ pending: PendingAccountMerge | null }>({
    key: pendingQueryKey,
    query: () => unwrap(api.auth.merge.pending.get()),
    enabled: () => userStore.isLoggedIn && toValue(options.enabled ?? true),
    staleTime: 0,
  })

  const pending = computed<PendingAccountMerge | null>(() => pendingData.value?.pending ?? null)
  const isInitialLoading = computed(
    () => userStore.isPending || (isPendingStatus.value && !pendingError.value),
  )

  const { mutateAsync: confirmMutation, isLoading: isConfirming } = useMutation({
    key: [ACCOUNT_MERGE_PENDING_QUERY_KEY, 'confirm'],
    mutation: (targetUserId: string) => unwrap(api.auth.merge.confirm.post({ targetUserId })),
  })

  const { mutateAsync: cancelMutation, isLoading: isCancelling } = useMutation({
    key: [ACCOUNT_MERGE_PENDING_QUERY_KEY, 'cancel'],
    mutation: () => assertOk(api.auth.merge.pending.delete()),
  })

  async function invalidateUserScopedCaches() {
    await Promise.allSettled([
      queryCache.invalidateQueries({ key: [ACCOUNT_MERGE_PENDING_QUERY_KEY] }),
      queryCache.invalidateQueries({ key: [ACCOUNT_CONNECTIONS_QUERY_KEY] }),
      queryCache.invalidateQueries({ key: [USER_RATINGS_QUERY_KEY] }),
      queryCache.invalidateQueries({ key: [FRIENDS_QUERY_KEY] }),
      queryCache.invalidateQueries({ key: [SUGGESTION_QUERY_KEY] }),
      queryCache.invalidateQueries({ key: [WORDLE_STATE_KEY] }),
      queryCache.invalidateQueries({ key: [WORDLE_STATS_KEY] }),
      queryCache.invalidateQueries({ key: [WORDLE_LEADERBOARD_KEY] }),
      queryCache.invalidateQueries({ key: [WORDLE_PRACTICE_KEY] }),
      queryCache.invalidateQueries({ key: [WORDLE_NOTIFICATION_QUERY_KEY] }),
      queryCache.invalidateQueries({ key: [WEATHER_NOTIFICATION_QUERY_KEY] }),
      queryCache.invalidateQueries({ key: [COCKTAIL_BAR_KEY] }),
      ...Object.values(RECORDS_QUERY_KEYS).map((key) =>
        queryCache.invalidateQueries({ key: [key] }),
      ),
    ])
  }

  async function confirmMerge(targetUserId: string): Promise<ConfirmSelfMergeResult | null> {
    if (isConfirming.value) return null

    try {
      const response = await confirmMutation(targetUserId)
      queryCache.setQueryData(pendingQueryKey(), { pending: null })
      await userStore.refetchUser()
      await invalidateUserScopedCaches()
      toast.success(`Аккаунты объединены в «${response.user.login}»`, {
        description: formatMergeResultSummary(response.result),
      })
      return response
    } catch (error) {
      if (error instanceof Response && error.status >= 400 && error.status < 500) {
        queryCache.setQueryData(pendingQueryKey(), { pending: null })
        void queryCache.invalidateQueries({ key: [ACCOUNT_MERGE_PENDING_QUERY_KEY] })
      }
      toast.error(await parseApiError(error, 'Не удалось объединить аккаунты'))
      return null
    }
  }

  async function cancelMerge(): Promise<boolean> {
    if (isCancelling.value) return false

    try {
      await cancelMutation()
      queryCache.setQueryData(pendingQueryKey(), { pending: null })
      void queryCache.invalidateQueries({ key: [ACCOUNT_MERGE_PENDING_QUERY_KEY] })
      return true
    } catch (error) {
      toast.error(await parseApiError(error, 'Не удалось отменить объединение'))
      return false
    }
  }

  return {
    pending,
    isPendingLoading,
    isInitialLoading,
    pendingError,
    isConfirming,
    isCancelling,
    refetchPending,
    confirmMerge,
    cancelMerge,
  }
}

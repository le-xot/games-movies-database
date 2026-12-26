import { useMutation, useQuery, useQueryCache } from '@pinia/colada'
import { computed } from 'vue'
import { toast } from 'vue-sonner'
import { WORDLE_NOTIFICATION_QUERY_KEY } from '@/composables/query-keys'
import { unwrap } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { useUser } from '@/stores/use-user'
import { parseApiError } from '@/utils/api-error'
import type { WordleNotificationStatus } from '@/lib/api'

export interface WordleNotificationUpdateInput {
  morningEnabled?: boolean
  eveningEnabled?: boolean
  morningTime?: string
  eveningTime?: string
}

export function useWordleNotification() {
  const api = useApi()
  const queryCache = useQueryCache()
  const userStore = useUser()

  const queryKey = () =>
    [WORDLE_NOTIFICATION_QUERY_KEY, userStore.currentUserId ?? 'guest'] as const

  const {
    data: status,
    isLoading,
    error,
    refetch,
  } = useQuery<WordleNotificationStatus>({
    key: queryKey,
    query: () => unwrap(api.wordle.notifications.get()),
    enabled: () => userStore.isLoggedIn,
    placeholderData: (prev) => prev,
  })

  const isInitialLoading = computed(() => isLoading.value && status.value === undefined)
  const isActive = computed(
    () =>
      Boolean(status.value?.available) &&
      Boolean(status.value?.connected) &&
      Boolean(status.value?.morningEnabled || status.value?.eveningEnabled),
  )

  const { mutateAsync: updateNotification, isLoading: isSaving } = useMutation({
    key: [WORDLE_NOTIFICATION_QUERY_KEY, 'update'],
    mutation: (payload: WordleNotificationUpdateInput) =>
      unwrap(api.wordle.notifications.patch(payload)),
    onSuccess: (next) => {
      queryCache.setQueryData(queryKey(), next)
    },
  })

  async function toggleSlot(
    slot: 'morningEnabled' | 'eveningEnabled',
    value: boolean,
  ): Promise<WordleNotificationStatus | null> {
    if (!status.value || isSaving.value) return null

    const previous = status.value
    const key = queryKey()
    queryCache.setQueryData<WordleNotificationStatus>(key, {
      ...previous,
      [slot]: value,
    })

    try {
      return await updateNotification(
        slot === 'morningEnabled' ? { morningEnabled: value } : { eveningEnabled: value },
      )
    } catch (err) {
      queryCache.setQueryData<WordleNotificationStatus>(key, previous)
      toast.error(await parseApiError(err, 'Не удалось сохранить настройку'))
      return null
    }
  }

  async function updateTimes(payload: {
    morningTime?: string
    eveningTime?: string
  }): Promise<WordleNotificationStatus | null> {
    if (!status.value || isSaving.value) return null

    try {
      const next = await updateNotification(payload)
      toast.success('Время напоминаний сохранено')
      return next
    } catch (err) {
      toast.error(await parseApiError(err, 'Не удалось сохранить время'))
      return null
    }
  }

  return {
    status,
    isLoading,
    isInitialLoading,
    error,
    isActive,
    isSaving,
    refetch,
    updateNotification,
    toggleSlot,
    updateTimes,
  }
}

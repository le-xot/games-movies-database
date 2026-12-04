import { useQueryCache } from '@pinia/colada'
import { acceptHMRUpdate, defineStore } from 'pinia'
import { ref } from 'vue'
import { toast } from 'vue-sonner'
import { SUGGESTION_QUERY_KEY } from '@/composables/query-keys'
import { assertOk, unwrap, type RecordEntity } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { useLoginDialog } from '@/stores/use-login-dialog'
import { useUser } from '@/stores/use-user'
import { parseApiError } from '@/utils/api-error'
import { createOptimisticSync } from '@/utils/optimistic-sync'

type LikeItem = NonNullable<RecordEntity['likes']>[number]

const LIKE_SYNC_DELAY_MS = 400

export const LIKE_QUERY_KEY = 'like'

export const useLike = defineStore('queue/use-like', () => {
  const api = useApi()
  const queryCache = useQueryCache()
  const userStore = useUser()
  const loginDialog = useLoginDialog()

  const pendingLikes = ref<Map<number, boolean>>(new Map())

  function setPending(recordId: number, liked: boolean) {
    const next = new Map(pendingLikes.value)
    next.set(recordId, liked)
    pendingLikes.value = next
  }

  function clearPending(recordId: number) {
    if (!pendingLikes.value.has(recordId)) return
    const next = new Map(pendingLikes.value)
    next.delete(recordId)
    pendingLikes.value = next
  }

  function buildOptimisticLike(recordId: number): LikeItem | null {
    const user = userStore.user
    if (!user) return null
    return {
      id: `optimistic:${recordId}:${user.id}`,
      userId: user.id,
      recordId,
      user,
      createdAt: new Date().toISOString(),
    }
  }

  function patchSuggestionCache(recordId: number, liked: boolean, created?: LikeItem) {
    const userId = userStore.currentUserId
    if (!userId) return

    const current = queryCache.getQueryData<RecordEntity[]>([SUGGESTION_QUERY_KEY])
    if (!current) return

    const next = current.map((record) => {
      if (record.id !== recordId) return record
      const existing = record.likes ?? []

      if (liked) {
        const entry = created
          ? { ...created, user: created.user ?? userStore.user ?? null }
          : buildOptimisticLike(recordId)
        if (!entry) return record
        return {
          ...record,
          likes: [...existing.filter((item) => item.userId !== userId), entry],
        }
      }

      return {
        ...record,
        likes: existing.filter((item) => item.userId !== userId),
      }
    })

    queryCache.setQueryData([SUGGESTION_QUERY_KEY], next)
  }

  const sync = createOptimisticSync<number, boolean>({
    delayMs: LIKE_SYNC_DELAY_MS,
    commit: async (recordId, liked) => {
      if (liked) {
        const created = await unwrap(api.likes.post({ recordId }))
        patchSuggestionCache(recordId, true, created)
      } else {
        await assertOk(api.likes({ recordId }).delete())
        patchSuggestionCache(recordId, false)
      }
    },
    onChange: (recordId, liked) => {
      setPending(recordId, liked)
    },
    onSettled: (recordId) => {
      clearPending(recordId)
    },
    onError: (_recordId, err) => {
      void parseApiError(err, 'Не удалось обновить лайк').then((description) => {
        toast.error('Ошибка лайка', { description })
      })
    },
  })

  function isServerLiked(item: RecordEntity): boolean {
    const userId = userStore.currentUserId
    if (!userId) return false
    return item.likes?.some((likeItem) => likeItem.userId === userId) ?? false
  }

  function isLiked(item: RecordEntity): boolean {
    if (pendingLikes.value.has(item.id)) {
      return pendingLikes.value.get(item.id) ?? false
    }
    return isServerLiked(item)
  }

  function getEffectiveLikes(item: RecordEntity): LikeItem[] {
    const base = item.likes ?? []
    const userId = userStore.currentUserId
    if (!userId || !pendingLikes.value.has(item.id)) return base

    const desired = pendingLikes.value.get(item.id)
    const hasOwn = base.some((likeItem) => likeItem.userId === userId)

    if (desired && !hasOwn) {
      const optimistic = buildOptimisticLike(item.id)
      return optimistic ? [...base, optimistic] : base
    }
    if (!desired && hasOwn) {
      return base.filter((likeItem) => likeItem.userId !== userId)
    }
    return base
  }

  /**
   * Мгновенно переключает лайк в UI и с дебаунсом синхронизирует с бэкендом.
   * Возвращает новое состояние (`true` = лайк, `false` = снят) или `null`, если пользователь не вошёл.
   */
  function toggleLike(item: RecordEntity): boolean | null {
    if (!userStore.isLoggedIn) {
      loginDialog.open()
      return null
    }

    const confirmed = isServerLiked(item)
    const nextLiked = !isLiked(item)
    sync.set(item.id, { confirmed, desired: nextLiked })
    return nextLiked
  }

  return {
    isLiked,
    getEffectiveLikes,
    toggleLike,
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useLike, import.meta.hot))
}

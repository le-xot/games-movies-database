import { useQueryCache } from '@pinia/colada'
import { acceptHMRUpdate, defineStore } from 'pinia'
import { ref } from 'vue'
import { toast } from 'vue-sonner'
import { RECORDS_QUERY_KEYS } from '@/composables/query-keys'
import { assertOk, type RecordGrade } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { parseApiError } from '@/utils/api-error'
import {
  emptyFriendsCounts,
  friendsTotal as sumFriendsCounts,
  getTopGrade,
  type FriendsCounts,
} from '@/utils/friends-rating'
import { createOptimisticSync } from '@/utils/optimistic-sync'
import type { MediaCardItem } from '@/components/media/media-card.types'

const RATING_SYNC_DELAY_MS = 400

/** Голосование друзей: мгновенный оптимистичный UI + дебаунс-синхронизация PUT/DELETE /ratings. */
export const useRating = defineStore('media/use-rating', () => {
  const api = useApi()
  const queryCache = useQueryCache()

  const pendingGrades = ref<Map<number, RecordGrade | null>>(new Map())

  function setPending(recordId: number, grade: RecordGrade | null) {
    const next = new Map(pendingGrades.value)
    next.set(recordId, grade)
    pendingGrades.value = next
  }

  function clearPending(recordId: number) {
    if (!pendingGrades.value.has(recordId)) return
    const next = new Map(pendingGrades.value)
    next.delete(recordId)
    pendingGrades.value = next
  }

  async function invalidateRecords() {
    await Promise.all(
      Object.values(RECORDS_QUERY_KEYS).map((key) =>
        queryCache.invalidateQueries({ key: [key] }).catch(() => {}),
      ),
    )
  }

  const sync = createOptimisticSync<number, RecordGrade | null>({
    delayMs: RATING_SYNC_DELAY_MS,
    commit: async (recordId, grade) => {
      if (grade !== null) {
        await assertOk(api.ratings({ recordId }).put({ grade }))
      } else {
        await assertOk(api.ratings({ recordId }).delete())
      }
      await invalidateRecords()
    },
    onChange: (recordId, grade) => {
      setPending(recordId, grade)
    },
    onSettled: (recordId) => {
      clearPending(recordId)
    },
    onError: (_recordId, err) => {
      void parseApiError(err, 'Не удалось сохранить оценку').then((description) => {
        toast.error('Ошибка оценки', { description })
      })
    },
  })

  function getEffectiveGrade(item: MediaCardItem): RecordGrade | null {
    if (pendingGrades.value.has(item.id)) {
      return pendingGrades.value.get(item.id) ?? null
    }
    return item.myGrade ?? null
  }

  function resolveRatingState(item: MediaCardItem) {
    const serverGrade = item.myGrade ?? null
    const baseCounts: FriendsCounts = {
      ...emptyFriendsCounts(),
      ...((item.friendsCounts as Partial<FriendsCounts> | null | undefined) ?? {}),
    }

    if (!pendingGrades.value.has(item.id)) {
      const total = item.friendsTotal ?? sumFriendsCounts(baseCounts)
      return {
        myGrade: serverGrade,
        friendsCounts: baseCounts,
        friendsTotal: total,
        friendsTop: item.friendsTop ?? getTopGrade(baseCounts),
      }
    }

    const desiredGrade = pendingGrades.value.get(item.id) ?? null
    const counts: FriendsCounts = { ...baseCounts }

    if (serverGrade !== desiredGrade) {
      if (serverGrade) {
        counts[serverGrade] = Math.max(0, (counts[serverGrade] ?? 0) - 1)
      }
      if (desiredGrade) {
        counts[desiredGrade] = (counts[desiredGrade] ?? 0) + 1
      }
    }

    const total = sumFriendsCounts(counts)
    return {
      myGrade: desiredGrade,
      friendsCounts: counts,
      friendsTotal: total,
      friendsTop: getTopGrade(counts),
    }
  }

  function toggleRating(item: MediaCardItem, grade: RecordGrade) {
    const confirmed = item.myGrade ?? null
    const current = getEffectiveGrade(item)
    const desired = current === grade ? null : grade
    sync.set(item.id, { confirmed, desired })
  }

  return {
    resolveRatingState,
    toggleRating,
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useRating, import.meta.hot))
}

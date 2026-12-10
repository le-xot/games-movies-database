import { useQuery, useQueryCache } from '@pinia/colada'
import { computed, ref } from 'vue'
import { POE2_OVERVIEW_KEY } from '@/composables/query-keys'
import { assertOk, unwrap, type Poe2OverviewDTO, type Poe2ProfilePatchDTO } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { parseApiError } from '@/utils/api-error'

export function usePoe2Overview() {
  const api = useApi()
  const queryCache = useQueryCache()

  const { data, isLoading, error, refetch } = useQuery<Poe2OverviewDTO>({
    key: [POE2_OVERVIEW_KEY],
    query: () => unwrap(api.poe2.overview.get()),
  })

  const isInitialLoading = computed(() => isLoading.value && data.value === undefined)
  const isSaving = ref(false)
  const isResetting = ref(false)
  const actionError = ref<string | null>(null)

  async function saveProfile(patch: Poe2ProfilePatchDTO): Promise<boolean> {
    isSaving.value = true
    actionError.value = null

    try {
      await unwrap(api.poe2.profile.patch(patch))
      await queryCache.invalidateQueries({ key: [POE2_OVERVIEW_KEY] })
      return true
    } catch (err) {
      actionError.value = await parseApiError(err, 'Не удалось сохранить настройки')
      return false
    } finally {
      isSaving.value = false
    }
  }

  async function resetEvents(): Promise<boolean> {
    isResetting.value = true
    actionError.value = null

    try {
      await assertOk(api.poe2.events.delete())
      await queryCache.invalidateQueries({ key: [POE2_OVERVIEW_KEY] })
      return true
    } catch (err) {
      actionError.value = await parseApiError(err, 'Не удалось сбросить события')
      return false
    } finally {
      isResetting.value = false
    }
  }

  function clearActionError() {
    actionError.value = null
  }

  return {
    overview: data,
    isLoading,
    isInitialLoading,
    error,
    refetch,
    isSaving,
    isResetting,
    actionError,
    clearActionError,
    saveProfile,
    resetEvents,
  }
}

import { defineQuery, useQuery } from '@pinia/colada'
import { reactive, ref } from 'vue'
import { STATS_QUERY_KEY } from '@/composables/query-keys'
import { unwrap } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { parseApiError } from '@/utils/api-error'
import type { RecordsStatsDTO } from '@/lib/api'

export const useStats = defineQuery(() => {
  const api = useApi()
  const error = ref<string | null>(null)

  const {
    data: stats,
    isLoading,
    refetch,
  } = useQuery<RecordsStatsDTO>({
    key: [STATS_QUERY_KEY],
    placeholderData: (previous) => previous,
    query: async () => {
      try {
        error.value = null
        const data = await unwrap(api.stats.records.get())
        return data
      } catch (err) {
        error.value = await parseApiError(err, 'Не удалось загрузить статистику')
        throw err
      }
    },
  })

  return reactive({ stats, isLoading, error, refetch })
})

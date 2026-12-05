import { defineQuery } from '@pinia/colada'
import { reactive } from 'vue'
import { useRecordMutations } from '@/composables/factories/record-mutations'
import { RECORDS_PAGE_SIZE, useRecordsList } from '@/composables/factories/records-list'
import { unwrap } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import type { RecordsQueryParams } from '@/composables/factories/create-params-store'

export interface ParamsStoreReturn {
  params: RecordsQueryParams
}

export interface RecordsStoreConfig {
  queryKey: string
  paramsStore: () => ParamsStoreReturn
  pageSize?: number
}

/**
 * Разделяемый запрос жанрового списка: тонкая надстройка над `useRecordsList`
 * (пагинация и ошибки) и `useRecordMutations` (правка/постер/удаление).
 *
 * Использует `defineQuery` вместо Pinia `defineStore`: `useInfiniteQuery` внутри
 * `defineStore` привязывает `onMounted`/`onUnmounted` к первому смонтированному
 * компоненту, после его размонтирования `entry.active` навсегда становится `false`,
 * и `invalidateQueries` от WS/мутаций перестаёт рефетчить список.
 */
export function createRecordsStore(config: RecordsStoreConfig) {
  return defineQuery(() => {
    const api = useApi()
    const paramsStoreInstance = config.paramsStore()
    const pageSize = config.pageSize ?? RECORDS_PAGE_SIZE

    const list = useRecordsList(() => ({
      key: [config.queryKey, paramsStoreInstance.params],
      pageSize,
      keepPreviousData: true,
      errorMessage: 'Не удалось загрузить записи',
      fetchPage: async (page, limit) => {
        const data = await unwrap(
          api.records.get({
            query: {
              ...paramsStoreInstance.params,
              page,
              limit,
            },
          }),
        )

        return { items: data.records, total: data.total }
      },
    }))

    const mutations = useRecordMutations({
      onChanged: () => list.retry(),
    })

    return reactive({
      items: list.items,
      total: list.total,
      isLoading: list.isLoading,
      error: list.error,
      hasNextPage: list.hasNextPage,
      isLoadingNext: list.isLoadingNext,
      loadNextPage: list.loadNextPage,
      retry: () => list.retry(),
      ...mutations,
    })
  })
}

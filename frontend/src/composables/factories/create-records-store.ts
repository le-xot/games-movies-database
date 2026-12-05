import { defineStore } from 'pinia'
import { useRecordMutations } from '@/composables/factories/record-mutations'
import { RECORDS_PAGE_SIZE, useRecordsList } from '@/composables/factories/records-list'
import { unwrap } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import type { RecordsQueryParams } from '@/composables/factories/create-params-store'

export interface ParamsStoreReturn {
  params: RecordsQueryParams
}

export interface RecordsStoreConfig {
  storeId: string
  queryKey: string
  paramsStore: () => ParamsStoreReturn
  pageSize?: number
}

/**
 * Стор жанрового списка: тонкая надстройка над `useRecordsList` (пагинация и
 * ошибки) и `useRecordMutations` (правка/постер/удаление). Собственной
 * механики списка здесь больше нет.
 */
export function createRecordsStore(config: RecordsStoreConfig) {
  return defineStore(config.storeId, () => {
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

    return {
      items: list.items,
      total: list.total,
      isLoading: list.isLoading,
      error: list.error,
      hasNextPage: list.hasNextPage,
      isLoadingNext: list.isLoadingNext,
      loadNextPage: list.loadNextPage,
      retry: () => list.retry(),
      ...mutations,
    }
  })
}

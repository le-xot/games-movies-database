import { useMutation, useQuery, useQueryCache } from '@pinia/colada'
import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { getDescendantFolderIds } from '@/composables/print-tree'
import {
  fetchPrintsList,
  normalizePrintsParams,
  printsFoldersQueryOptions,
  printsListQueryKey,
  PRINTS_GC_TIME_MS,
  PRINTS_STALE_TIME_MS,
  type PrintsFilterParams,
} from '@/composables/prints-prefetch'
import {
  PRINTS_DETAIL_QUERY_KEY,
  PRINTS_FOLDERS_QUERY_KEY,
  PRINTS_LIST_QUERY_KEY,
} from '@/composables/query-keys'
import { assertOk, unwrap } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import type { PrintCoverDto, PrintFileDto, PrintFolderDto, PrintItemDto } from '@/lib/api'

function derivePrintsFromAllCache(
  queryCache: ReturnType<typeof useQueryCache>,
  params: PrintsFilterParams,
): PrintItemDto[] | undefined {
  if (params.search !== '') return undefined

  const allEntry = queryCache.get<PrintItemDto[]>(
    printsListQueryKey({ folderId: undefined, includeSubfolders: false, search: '' }),
  )
  if (!allEntry || allEntry.state.value.status !== 'success' || allEntry.stale) {
    return undefined
  }

  const allPrints = allEntry.state.value.data
  if (params.folderId === undefined) return allPrints

  if (params.folderId === 'root') {
    return params.includeSubfolders ? allPrints : allPrints.filter((item) => item.folderId === null)
  }

  if (!params.includeSubfolders) {
    return allPrints.filter((item) => item.folderId === params.folderId)
  }

  const foldersEntry = queryCache.get<PrintFolderDto[]>([PRINTS_FOLDERS_QUERY_KEY])
  if (!foldersEntry || foldersEntry.state.value.status !== 'success' || foldersEntry.stale) {
    return undefined
  }

  const descendantIds = getDescendantFolderIds(foldersEntry.state.value.data, params.folderId)
  return allPrints.filter((item) => item.folderId !== null && descendantIds.has(item.folderId))
}

export function usePrintsFolders() {
  const api = useApi()

  const query = useQuery<PrintFolderDto[]>(printsFoldersQueryOptions(api))

  const folders = computed(() => query.data.value ?? [])
  const isInitialLoading = computed(
    () => (query.isPending.value || query.isLoading.value) && query.data.value === undefined,
  )
  const isFetched = computed(() => query.status.value === 'success')

  return {
    folders,
    isInitialLoading,
    isFetched,
    error: query.error,
    refetch: query.refetch,
  }
}

export function usePrintsList(params: MaybeRefOrGetter<PrintsFilterParams>) {
  const api = useApi()
  const queryCache = useQueryCache()

  const normalized = computed(() => normalizePrintsParams(toValue(params)))

  const query = useQuery<PrintItemDto[]>({
    key: () => printsListQueryKey(normalized.value),
    query: () => fetchPrintsList(api, normalized.value),
    placeholderData: (previous, previousEntry) => {
      const current = normalized.value
      const [, currentFolderKey, currentDepthKey] = printsListQueryKey(current)

      if (
        previous &&
        previous.length > 0 &&
        previousEntry?.key[1] === currentFolderKey &&
        previousEntry?.key[2] === currentDepthKey
      ) {
        return previous
      }

      return derivePrintsFromAllCache(queryCache, current)
    },
    staleTime: PRINTS_STALE_TIME_MS,
    gcTime: PRINTS_GC_TIME_MS,
  })

  const prints = computed(() => query.data.value ?? [])
  const isInitialLoading = computed(
    () => (query.isPending.value || query.isLoading.value) && query.data.value === undefined,
  )

  return {
    prints,
    isInitialLoading,
    isFetching: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  }
}

/**
 * Сводные счётчики всего каталога («Все принты» и карточки без папки) из общего
 * запроса списка — переиспользует тот же кэш, что и `derivePrintsFromAllCache`.
 */
export function usePrintsCatalogTotals() {
  const { prints, isInitialLoading } = usePrintsList(() => ({
    folderId: undefined,
    includeSubfolders: false,
    search: '',
  }))

  const totalCount = computed(() => prints.value.length)
  const unfiledCount = computed(() => prints.value.filter((item) => item.folderId === null).length)

  return {
    allPrints: prints,
    totalCount,
    unfiledCount,
    isInitialLoading,
  }
}

export function usePrintDetail(printId: MaybeRefOrGetter<string | undefined>) {
  const api = useApi()

  const normalizedId = computed(() => toValue(printId) ?? '')

  const query = useQuery<PrintItemDto>({
    key: () => [PRINTS_DETAIL_QUERY_KEY, normalizedId.value],
    query: () => unwrap(api.prints({ id: normalizedId.value }).get()),
    enabled: () => normalizedId.value.length > 0,
    staleTime: PRINTS_STALE_TIME_MS,
    gcTime: PRINTS_GC_TIME_MS,
  })

  return {
    print: computed(() => query.data.value ?? null),
    error: query.error,
  }
}

export function usePrintsMutations() {
  const api = useApi()
  const queryCache = useQueryCache()

  async function invalidateAll() {
    await Promise.all([
      queryCache.invalidateQueries({ key: [PRINTS_FOLDERS_QUERY_KEY] }),
      queryCache.invalidateQueries({ key: [PRINTS_LIST_QUERY_KEY] }),
      queryCache.invalidateQueries({ key: [PRINTS_DETAIL_QUERY_KEY] }),
    ])
  }

  const createFolder = useMutation({
    mutation: (input: { name: string; parentId?: string | null; sortOrder?: number }) =>
      unwrap<PrintFolderDto>(api.prints.folders.post(input)),
    onSuccess: invalidateAll,
  })

  const updateFolder = useMutation({
    mutation: (input: {
      id: string
      name?: string
      parentId?: string | null
      sortOrder?: number
    }) => {
      const { id, ...body } = input
      return unwrap<PrintFolderDto>(api.prints.folders({ id }).patch(body))
    },
    onSuccess: invalidateAll,
  })

  const deleteFolder = useMutation({
    mutation: (id: string) => assertOk(api.prints.folders({ id }).delete()),
    onSuccess: invalidateAll,
  })

  const createPrint = useMutation({
    mutation: (input: {
      title: string
      description?: string | null
      sourceUrl?: string | null
      folderId?: string | null
    }) => unwrap<PrintItemDto>(api.prints.post(input)),
    onSuccess: invalidateAll,
  })

  const updatePrint = useMutation({
    mutation: (input: {
      id: string
      title?: string
      description?: string | null
      sourceUrl?: string | null
      folderId?: string | null
    }) => {
      const { id, ...body } = input
      return unwrap<PrintItemDto>(api.prints({ id }).patch(body))
    },
    onSuccess: invalidateAll,
  })

  const deletePrint = useMutation({
    mutation: (id: string) => assertOk(api.prints({ id }).delete()),
    onSuccess: invalidateAll,
  })

  const uploadCover = useMutation({
    mutation: (input: { printId: string; file: File }) =>
      unwrap<PrintCoverDto>(api.prints({ id: input.printId }).covers.post({ file: input.file })),
    onSuccess: invalidateAll,
  })

  const reorderCovers = useMutation({
    mutation: (input: { printId: string; coverIds: string[] }) =>
      unwrap<PrintCoverDto[]>(
        api.prints({ id: input.printId }).covers.order.patch({ coverIds: input.coverIds }),
      ),
    onSuccess: invalidateAll,
  })

  const deleteCover = useMutation({
    mutation: (input: { printId: string; coverId: string }) =>
      assertOk(api.prints({ id: input.printId }).covers({ coverId: input.coverId }).delete()),
    onSuccess: invalidateAll,
  })

  const uploadFile = useMutation({
    mutation: (input: { printId: string; file: File }) =>
      unwrap<PrintFileDto>(api.prints({ id: input.printId }).files.post({ file: input.file })),
    onSuccess: invalidateAll,
  })

  const deleteFile = useMutation({
    mutation: (input: { printId: string; fileId: string }) =>
      assertOk(api.prints({ id: input.printId }).files({ fileId: input.fileId }).delete()),
    onSuccess: invalidateAll,
  })

  return {
    createFolder,
    updateFolder,
    deleteFolder,
    createPrint,
    updatePrint,
    deletePrint,
    uploadCover,
    reorderCovers,
    deleteCover,
    uploadFile,
    deleteFile,
  }
}

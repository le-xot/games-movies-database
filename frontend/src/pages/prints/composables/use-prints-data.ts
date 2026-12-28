import { useMutation, useQuery, useQueryCache } from '@pinia/colada'
import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import {
  PRINTS_DETAIL_QUERY_KEY,
  PRINTS_FOLDERS_QUERY_KEY,
  PRINTS_LIST_QUERY_KEY,
} from '@/composables/query-keys'
import { assertOk, unwrap } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import type { PrintCoverDto, PrintFileDto, PrintFolderDto, PrintItemDto } from '@/lib/api'

export interface PrintsFilterParams {
  folderId: string | undefined
  includeSubfolders: boolean
  search: string
}

const STALE_TIME_MS = 60_000
const GC_TIME_MS = 5 * 60_000

export function usePrintsFolders() {
  const api = useApi()

  const query = useQuery<PrintFolderDto[]>({
    key: [PRINTS_FOLDERS_QUERY_KEY],
    query: () => unwrap(api.prints.folders.get()),
    staleTime: STALE_TIME_MS,
    gcTime: GC_TIME_MS,
  })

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

  const normalized = computed(() => {
    const raw = toValue(params)
    return {
      folderId: raw.folderId,
      includeSubfolders: raw.includeSubfolders,
      search: raw.search.trim(),
    }
  })

  const query = useQuery<PrintItemDto[]>({
    key: () => [
      PRINTS_LIST_QUERY_KEY,
      normalized.value.folderId ?? 'all',
      normalized.value.includeSubfolders ? 'deep' : 'flat',
      normalized.value.search,
    ],
    query: () => {
      const current = normalized.value
      return unwrap(
        api.prints.get({
          query: {
            ...(current.folderId !== undefined ? { folderId: current.folderId } : {}),
            includeSubfolders: current.includeSubfolders,
            ...(current.search !== '' ? { search: current.search } : {}),
          },
        }),
      )
    },
    placeholderData: (previous, previousEntry) => {
      if (!previous || previous.length === 0) return undefined
      const currentFolderKey = normalized.value.folderId ?? 'all'
      const currentDepthKey = normalized.value.includeSubfolders ? 'deep' : 'flat'
      if (previousEntry?.key[1] !== currentFolderKey || previousEntry?.key[2] !== currentDepthKey) {
        return undefined
      }
      return previous
    },
    staleTime: STALE_TIME_MS,
    gcTime: GC_TIME_MS,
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

export function usePrintDetail(printId: MaybeRefOrGetter<string | undefined>) {
  const api = useApi()

  const normalizedId = computed(() => toValue(printId) ?? '')

  const query = useQuery<PrintItemDto>({
    key: () => [PRINTS_DETAIL_QUERY_KEY, normalizedId.value],
    query: () => unwrap(api.prints({ id: normalizedId.value }).get()),
    enabled: () => normalizedId.value.length > 0,
    staleTime: STALE_TIME_MS,
    gcTime: GC_TIME_MS,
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

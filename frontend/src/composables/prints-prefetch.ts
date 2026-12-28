import { useQueryCache, type UseQueryEntry } from '@pinia/colada'
import { PRINTS_FOLDERS_QUERY_KEY, PRINTS_LIST_QUERY_KEY } from '@/composables/query-keys'
import { unwrap } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { preloadImageUrl } from '@/utils/image'
import type { PrintFolderDto, PrintItemDto } from '@/lib/api'

export interface PrintsFilterParams {
  folderId: string | undefined
  includeSubfolders: boolean
  search: string
}

export const PRINTS_STALE_TIME_MS = 60_000
export const PRINTS_GC_TIME_MS = 5 * 60_000

/**
 * Сколько первых обложек раздела 3D прогреваем до клика: четыре полных ряда
 * 3-колоночной десктопной сетки закрывают первый экран без лишней нагрузки.
 */
export const PREFETCH_PRINT_COVER_LIMIT = 12

type ApiClient = ReturnType<typeof useApi>

export function normalizePrintsParams(raw: PrintsFilterParams): PrintsFilterParams {
  return {
    folderId: raw.folderId,
    includeSubfolders: raw.includeSubfolders,
    search: raw.search.trim(),
  }
}

export function printsListQueryKey(params: PrintsFilterParams) {
  return [
    PRINTS_LIST_QUERY_KEY,
    params.folderId ?? 'all',
    params.includeSubfolders ? 'deep' : 'flat',
    params.search,
  ] as const
}

export function fetchPrintsList(
  api: ApiClient,
  params: PrintsFilterParams,
): Promise<PrintItemDto[]> {
  return unwrap(
    api.prints.get({
      query: {
        ...(params.folderId !== undefined ? { folderId: params.folderId } : {}),
        includeSubfolders: params.includeSubfolders,
        ...(params.search !== '' ? { search: params.search } : {}),
      },
    }),
  )
}

export function printsFoldersQueryOptions(api: ApiClient) {
  return {
    key: [PRINTS_FOLDERS_QUERY_KEY] as const,
    query: () => unwrap(api.prints.folders.get()),
    staleTime: PRINTS_STALE_TIME_MS,
    gcTime: PRINTS_GC_TIME_MS,
  }
}

export function warmPrintCovers(
  items: readonly PrintItemDto[],
  preload: (url?: string | null) => void = preloadImageUrl,
) {
  for (const item of items.slice(0, PREFETCH_PRINT_COVER_LIMIT)) {
    const coverUrl = item.covers[0]?.url
    if (coverUrl) {
      preload(coverUrl)
    }
  }
}

function refreshAndUntrack<T>(
  queryCache: ReturnType<typeof useQueryCache>,
  entry: UseQueryEntry<T>,
): Promise<T | undefined> {
  if (entry.state.value.status === 'success' && !entry.stale) {
    return Promise.resolve(entry.state.value.data)
  }

  return queryCache
    .refresh(entry)
    .then((state) => (state.status === 'success' ? state.data : undefined))
    .catch(() => undefined)
    .finally(() => {
      queryCache.untrack(entry, null)
    })
}

export async function prefetchPrintsFolder(
  params: PrintsFilterParams,
  preload: (url?: string | null) => void = preloadImageUrl,
): Promise<void> {
  const api = useApi()
  const queryCache = useQueryCache()
  const normalized = normalizePrintsParams(params)
  const entry = queryCache.ensure<PrintItemDto[]>({
    key: printsListQueryKey(normalized),
    query: () => fetchPrintsList(api, normalized),
    staleTime: PRINTS_STALE_TIME_MS,
    gcTime: PRINTS_GC_TIME_MS,
  })

  const data = await refreshAndUntrack(queryCache, entry)
  if (data) warmPrintCovers(data, preload)
}

export async function prefetchPrintsWorkspace(
  preload: (url?: string | null) => void = preloadImageUrl,
): Promise<void> {
  const api = useApi()
  const queryCache = useQueryCache()
  const foldersEntry = queryCache.ensure<PrintFolderDto[]>(printsFoldersQueryOptions(api))

  await Promise.all([
    refreshAndUntrack(queryCache, foldersEntry),
    prefetchPrintsFolder({ folderId: undefined, includeSubfolders: false, search: '' }, preload),
  ])
}

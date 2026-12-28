import { computed, ref, watch, type ComputedRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { usePrintDetail } from '@/composables/use-prints-data'
import type { ScrollContainerRef } from '@/composables/use-scroll-container'
import type { PrintFolderDto, PrintItemDto } from '@/lib/api'

function parseQueryString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim().length > 0) return value.trim()
  if (Array.isArray(value) && typeof value[0] === 'string' && value[0].trim().length > 0) {
    return value[0].trim()
  }
  return undefined
}

export function buildPrintsQuery(updates: {
  folder?: string | undefined
  includeSubfolders?: boolean
  print?: string | undefined
  search?: string | undefined
}) {
  const query: Record<string, string> = {}
  if (updates.folder) {
    query.folder = updates.folder
    if (updates.folder !== 'root' && updates.includeSubfolders === false) {
      query.flat = '1'
    }
  }
  if (updates.search && updates.search.trim().length > 0) {
    query.q = updates.search.trim()
  }
  if (updates.print) {
    query.print = updates.print
  }
  return query
}

function queriesMatch(a: Record<string, unknown>, b: Record<string, string>): boolean {
  const keysA = Object.keys(a).filter((k) => parseQueryString(a[k]) !== undefined)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  return keysB.every((k) => parseQueryString(a[k]) === b[k])
}

export interface PrintsRouteStateOptions {
  folders: ComputedRef<PrintFolderDto[]>
  isFoldersFetched: ComputedRef<boolean>
  prints: ComputedRef<PrintItemDto[]>
  scrollContainer: ScrollContainerRef
}

export function usePrintsRouteState(options: PrintsRouteStateOptions) {
  const route = useRoute()
  const router = useRouter()

  const selectedFolderId = computed<string | undefined>(() => parseQueryString(route.query.folder))
  const includeSubfolders = computed<boolean>(() => {
    const folder = selectedFolderId.value
    if (!folder || folder === 'root') return false
    return parseQueryString(route.query.flat) !== '1'
  })
  const searchQuery = computed<string>(() => parseQueryString(route.query.q) ?? '')
  const activePrintId = computed<string | undefined>(() => parseQueryString(route.query.print))

  const lastOpenedPrint = ref<PrintItemDto | null>(null)
  let openedPrintInHistory = false

  const printInList = computed<PrintItemDto | null>(() => {
    const id = activePrintId.value
    if (!id) return null
    return options.prints.value.find((item) => item.id === id) ?? null
  })

  const fallbackPrintId = computed<string | undefined>(() => {
    const id = activePrintId.value
    if (!id || printInList.value) return undefined
    return id
  })

  const { print: fallbackPrint, error: fallbackPrintError } = usePrintDetail(fallbackPrintId)

  async function navigateFolder(folderId: string | undefined) {
    openedPrintInHistory = false
    lastOpenedPrint.value = null
    const nextQuery = buildPrintsQuery({
      folder: folderId,
      includeSubfolders: Boolean(folderId && folderId !== 'root'),
      search: searchQuery.value,
      print: undefined,
    })
    if (queriesMatch(route.query, nextQuery)) return
    await router.push({ query: nextQuery })
  }

  async function toggleIncludeSubfolders(checked: boolean) {
    const nextQuery = buildPrintsQuery({
      folder: selectedFolderId.value,
      includeSubfolders: checked,
      search: searchQuery.value,
      print: activePrintId.value,
    })
    if (queriesMatch(route.query, nextQuery)) return
    await router.replace({ query: nextQuery })
  }

  async function setSearchQuery(nextSearch: string) {
    const nextQuery = buildPrintsQuery({
      folder: selectedFolderId.value,
      includeSubfolders: includeSubfolders.value,
      search: nextSearch,
      print: activePrintId.value,
    })
    if (queriesMatch(route.query, nextQuery)) return
    await router.replace({ query: nextQuery })
  }

  async function openPrintDetail(item: PrintItemDto) {
    lastOpenedPrint.value = item
    const nextQuery = buildPrintsQuery({
      folder: selectedFolderId.value,
      includeSubfolders: includeSubfolders.value,
      search: searchQuery.value,
      print: item.id,
    })
    if (queriesMatch(route.query, nextQuery)) return
    openedPrintInHistory = true
    await router.push({ query: nextQuery })
  }

  async function closePrintDetail(optionsArg?: { forceReplace?: boolean }) {
    lastOpenedPrint.value = null
    if (!activePrintId.value) return

    if (openedPrintInHistory && !optionsArg?.forceReplace) {
      openedPrintInHistory = false
      router.back()
      return
    }

    openedPrintInHistory = false
    await router.replace({
      query: buildPrintsQuery({
        folder: selectedFolderId.value,
        includeSubfolders: includeSubfolders.value,
        search: searchQuery.value,
        print: undefined,
      }),
    })
  }

  watch(activePrintId, (id) => {
    if (!id) {
      openedPrintInHistory = false
      lastOpenedPrint.value = null
    }
  })

  // Если в URL передан удалённый folderId — мягко возвращаемся в «Все принты» без лишней записи в истории.
  watch(
    [options.isFoldersFetched, options.folders, selectedFolderId],
    ([fetched, list, id]) => {
      if (!fetched || !id || id === 'root') return
      if (!list.some((folder) => folder.id === id)) {
        openedPrintInHistory = false
        lastOpenedPrint.value = null
        void router.replace({
          query: buildPrintsQuery({
            folder: undefined,
            search: searchQuery.value,
            print: activePrintId.value,
          }),
        })
      }
    },
    { immediate: true },
  )

  watch(selectedFolderId, () => {
    options.scrollContainer.value?.scrollTo({ top: 0 })
  })

  watch(
    [printInList, fallbackPrint, activePrintId],
    ([inList, fetched, id]) => {
      if (!id) {
        lastOpenedPrint.value = null
        return
      }
      const resolved = inList ?? (fetched?.id === id ? fetched : null)
      if (resolved) lastOpenedPrint.value = resolved
    },
    { immediate: true },
  )

  watch(fallbackPrintError, (err) => {
    if (
      fallbackPrintId.value &&
      err instanceof Response &&
      (err.status === 404 || err.status === 400)
    ) {
      void closePrintDetail({ forceReplace: true })
    }
  })

  const activePrint = computed<PrintItemDto | null>(() => {
    const id = activePrintId.value
    if (!id) return null
    if (printInList.value) return printInList.value
    if (fallbackPrint.value?.id === id) return fallbackPrint.value
    return lastOpenedPrint.value?.id === id ? lastOpenedPrint.value : null
  })

  const isDetailOpen = computed({
    get: () => activePrint.value !== null,
    set: (value: boolean) => {
      if (!value) {
        void closePrintDetail()
      }
    },
  })

  return {
    selectedFolderId,
    includeSubfolders,
    searchQuery,
    activePrintId,
    activePrint,
    isDetailOpen,
    lastOpenedPrint,
    navigateFolder,
    toggleIncludeSubfolders,
    setSearchQuery,
    openPrintDetail,
    closePrintDetail,
  }
}

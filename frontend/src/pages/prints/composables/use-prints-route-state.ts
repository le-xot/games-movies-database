import { computed, ref, watch, type ComputedRef, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { usePrintDetail } from '@/pages/prints/composables/use-prints-data'
import type { ScrollContainerRef } from '@/composables/use-scroll-container'
import type { PrintFolderDto, PrintItemDto } from '@/lib/api'

function parseQueryString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim().length > 0) return value.trim()
  if (Array.isArray(value) && typeof value[0] === 'string' && value[0].trim().length > 0) {
    return value[0].trim()
  }
  return undefined
}

function buildPrintsQuery(updates: {
  folder?: string | undefined
  recursive?: boolean
  print?: string | undefined
}) {
  const query: Record<string, string> = {}
  if (updates.folder) query.folder = updates.folder
  if (updates.folder && updates.recursive) query.recursive = '1'
  if (updates.print) query.print = updates.print
  return query
}

export interface PrintsRouteStateOptions {
  folders: ComputedRef<PrintFolderDto[]>
  isFoldersFetched: ComputedRef<boolean>
  prints: ComputedRef<PrintItemDto[]>
  isDeletingFolder: Ref<boolean>
  scrollContainer: ScrollContainerRef
}

export function usePrintsRouteState(options: PrintsRouteStateOptions) {
  const route = useRoute()
  const router = useRouter()

  const selectedFolderId = computed<string | undefined>(() => parseQueryString(route.query.folder))
  const includeSubfolders = computed<boolean>(() => parseQueryString(route.query.recursive) === '1')
  const activePrintId = computed<string | undefined>(() => parseQueryString(route.query.print))

  const lastOpenedPrint = ref<PrintItemDto | null>(null)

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
    lastOpenedPrint.value = null
    await router.replace({
      query: buildPrintsQuery({
        folder: folderId,
        recursive: folderId ? includeSubfolders.value : false,
        print: undefined,
      }),
    })
  }

  async function toggleIncludeSubfolders(checked: boolean) {
    await router.replace({
      query: buildPrintsQuery({
        folder: selectedFolderId.value,
        recursive: checked,
        print: activePrintId.value,
      }),
    })
  }

  async function openPrintDetail(item: PrintItemDto) {
    lastOpenedPrint.value = item
    await router.replace({
      query: buildPrintsQuery({
        folder: selectedFolderId.value,
        recursive: includeSubfolders.value,
        print: item.id,
      }),
    })
  }

  async function closePrintDetail() {
    lastOpenedPrint.value = null
    if (!activePrintId.value) return
    await router.replace({
      query: buildPrintsQuery({
        folder: selectedFolderId.value,
        recursive: includeSubfolders.value,
        print: undefined,
      }),
    })
  }

  // Если в URL передан удалённый folderId — мягко возвращаемся в «Все принты»,
  // даже когда список папок пустой (`[]`).
  watch(
    [options.isFoldersFetched, options.folders, selectedFolderId, options.isDeletingFolder],
    ([fetched, list, id, deleting]) => {
      if (!fetched || deleting || !id || id === 'root') return
      if (!list.some((folder) => folder.id === id)) {
        void navigateFolder(undefined)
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
      void closePrintDetail()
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
    activePrintId,
    activePrint,
    isDetailOpen,
    lastOpenedPrint,
    navigateFolder,
    toggleIncludeSubfolders,
    openPrintDetail,
    closePrintDetail,
  }
}

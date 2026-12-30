<script setup lang="ts">
import {
  Box,
  ChevronRight,
  Folder,
  FolderPlus,
  Layers,
  Plus,
  RotateCcw,
  Search,
  SearchX,
  X,
} from '@lucide/vue'
import { refDebounced } from '@vueuse/core'
import { computed, ref, watch } from 'vue'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  buildFolderTree,
  getChildFolders,
  getFolderBreadcrumbs,
  getPrintsSectionState,
  PRINT_FORMS,
} from '@/composables/print-tree'
import { prefetchPrintsFolder } from '@/composables/prints-prefetch'
import {
  usePrintsCatalogTotals,
  usePrintsFolders,
  usePrintsList,
} from '@/composables/use-prints-data'
import { useScrollContainer } from '@/composables/use-scroll-container'
import PrintCard from '@/pages/prints/components/PrintCard.vue'
import PrintDetailDialog from '@/pages/prints/components/PrintDetailDialog.vue'
import { usePrintsRouteState } from '@/pages/prints/composables/use-prints-route-state'
import { usePrintEditor } from '@/stores/use-print-editor'
import { useUser } from '@/stores/use-user'
import { pluralRu } from '@/utils/plural-ru'
import type { PrintItemDto } from '@/lib/api'

const userStore = useUser()
const printEditor = usePrintEditor()
const scrollContainer = useScrollContainer()

const isAdmin = computed(() => userStore.isRealAdmin)

const {
  folders,
  isInitialLoading: isFoldersLoading,
  isFetched: isFoldersFetched,
  error: foldersError,
  refetch: refetchFolders,
} = usePrintsFolders()

const { totalCount: catalogTotalCount, isInitialLoading: isCatalogTotalsLoading } =
  usePrintsCatalogTotals()

const printsRef = ref<PrintItemDto[]>([])

const {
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
} = usePrintsRouteState({
  folders,
  isFoldersFetched,
  prints: computed(() => printsRef.value),
  scrollContainer,
})

const searchInput = ref(searchQuery.value)
const debouncedSearch = refDebounced(searchInput, 220)

watch(searchQuery, (fromUrl) => {
  if (fromUrl !== searchInput.value.trim()) {
    searchInput.value = fromUrl
  }
})

watch(debouncedSearch, (next) => {
  void setSearchQuery(next)
})

const effectiveSearch = computed(() => debouncedSearch.value.trim())

const {
  prints,
  isInitialLoading: isPrintsLoading,
  error: printsError,
  refetch: refetchPrints,
} = usePrintsList(() => ({
  folderId: selectedFolderId.value,
  includeSubfolders: includeSubfolders.value,
  search: effectiveSearch.value,
}))

watch(
  prints,
  (list) => {
    printsRef.value = list
  },
  { immediate: true },
)

watch(
  () => printEditor.lastChange,
  (change) => {
    if (!change) return
    if (change.kind === 'updated' && lastOpenedPrint.value?.id === change.print.id) {
      lastOpenedPrint.value = change.print
    } else if (change.kind === 'deleted' && activePrintId.value === change.id) {
      void closePrintDetail({ forceReplace: true })
    } else if (change.kind === 'created') {
      void openPrintDetail(change.print)
    }
  },
)

const folderTree = computed(() => buildFolderTree(folders.value))
const folderById = computed(() => new Map(folders.value.map((folder) => [folder.id, folder])))

const totalCountByFolderId = computed(() => {
  const map = new Map<string, number>()
  const walk = (nodes: ReturnType<typeof buildFolderTree>) => {
    for (const node of nodes) {
      map.set(node.folder.id, node.totalPrintCount)
      walk(node.children)
    }
  }
  walk(folderTree.value)
  return map
})

const currentRealFolderId = computed<string | null>(() => {
  const id = selectedFolderId.value
  if (!id || id === 'root') return null
  return folderById.value.has(id) ? id : null
})

const currentFolder = computed(() =>
  currentRealFolderId.value ? (folderById.value.get(currentRealFolderId.value) ?? null) : null,
)

const pageHeading = computed(() => {
  if (selectedFolderId.value === 'root') return 'Без папки'
  return currentFolder.value?.name ?? '3D-мастерская'
})

const breadcrumbs = computed(() => getFolderBreadcrumbs(folders.value, currentRealFolderId.value))
const hasSearch = computed(() => effectiveSearch.value !== '')

const childFolders = computed(() => {
  if (hasSearch.value || selectedFolderId.value === undefined) return []
  return getChildFolders(folders.value, currentRealFolderId.value)
})

const showFolderBadgeOnCards = computed(
  () => selectedFolderId.value === undefined || includeSubfolders.value || hasSearch.value,
)

const headerCountText = computed(() => {
  if (isPrintsLoading.value) return ''
  const count = prints.value.length
  return `${count} ${pluralRu(count, PRINT_FORMS)}`
})

const sectionState = computed(() =>
  getPrintsSectionState({
    childFolderCount: childFolders.value.length,
    printCount: prints.value.length,
    isPrintsLoading: isPrintsLoading.value,
    isFoldersLoading: isFoldersLoading.value,
    hasPrintsError: Boolean(printsError.value),
    hasFoldersError: Boolean(foldersError.value),
    hasSearch: hasSearch.value,
    selectedFolderId: selectedFolderId.value,
    includeSubfolders: includeSubfolders.value,
    isAdmin: isAdmin.value,
  }),
)

function clearSearch() {
  searchInput.value = ''
  void setSearchQuery('')
}

function retryLoad() {
  if (foldersError.value) void refetchFolders()
  if (printsError.value) void refetchPrints()
}

function prefetchFolder(folderId: string | undefined, recursive?: boolean) {
  const useRecursive = recursive ?? Boolean(folderId && folderId !== 'root')
  void prefetchPrintsFolder({
    folderId,
    includeSubfolders: folderId ? useRecursive : false,
    search: effectiveSearch.value,
  })
}
</script>

<template>
  <div class="flex h-full flex-col gap-5">
    <ErrorRetry
      v-if="foldersError || printsError"
      message="Не удалось загрузить данные 3D-мастерской"
      @retry="retryLoad"
    />

    <header class="flex flex-col gap-3">
      <nav
        v-if="selectedFolderId !== undefined"
        aria-label="Текущий путь"
        class="flex min-w-0 flex-wrap items-center gap-1 text-xs"
      >
        <button
          type="button"
          class="text-muted-foreground hover:text-foreground inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 transition-colors hover:bg-white/[0.06]"
          @mouseenter="prefetchFolder(undefined)"
          @focusin="prefetchFolder(undefined)"
          @click="navigateFolder(undefined)"
        >
          <Layers class="size-3.5 shrink-0" aria-hidden="true" />
          <span>Все принты</span>
        </button>

        <template v-if="selectedFolderId === 'root'">
          <ChevronRight class="text-muted-foreground/45 size-3.5 shrink-0" aria-hidden="true" />
          <span aria-current="page" class="text-foreground px-1.5 py-0.5 font-medium">
            Без папки
          </span>
        </template>

        <template v-for="(crumb, index) in breadcrumbs" :key="crumb.id">
          <ChevronRight class="text-muted-foreground/45 size-3.5 shrink-0" aria-hidden="true" />
          <button
            type="button"
            :aria-current="index === breadcrumbs.length - 1 ? 'page' : undefined"
            class="max-w-52 cursor-pointer truncate rounded px-1.5 py-0.5 transition-colors"
            :class="
              index === breadcrumbs.length - 1
                ? 'text-foreground font-medium'
                : 'text-muted-foreground hover:text-foreground hover:bg-white/[0.06]'
            "
            @mouseenter="prefetchFolder(crumb.id)"
            @focusin="prefetchFolder(crumb.id)"
            @click="navigateFolder(crumb.id)"
          >
            {{ crumb.name }}
          </button>
        </template>
      </nav>

      <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div class="flex min-w-0 flex-wrap items-baseline gap-2.5">
          <h1 class="text-foreground truncate text-2xl font-semibold tracking-tight">
            {{ pageHeading }}
          </h1>
          <Skeleton v-if="isPrintsLoading" class="h-4 w-16" aria-hidden="true" />
          <span v-else-if="headerCountText" class="text-muted-foreground text-sm tabular-nums">
            {{ headerCountText }}
          </span>
        </div>

        <div class="flex w-full flex-col gap-2 sm:flex-row sm:items-center lg:w-auto">
          <div class="relative min-w-0 flex-1 sm:w-80 lg:w-96">
            <Search
              aria-hidden="true"
              class="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            />
            <Input
              v-model="searchInput"
              class="placeholder:text-muted-foreground/80 h-9 border-white/[0.1] bg-white/[0.03] pr-9 pl-9 focus-visible:border-white/25"
              placeholder="Поиск по названию и заметке"
              aria-label="Поиск по названию и заметке"
            />
            <button
              v-if="searchInput.length > 0"
              type="button"
              aria-label="Очистить поиск"
              class="text-muted-foreground hover:text-foreground focus-visible:ring-ring focus-visible:text-foreground absolute inset-y-0 end-0 flex cursor-pointer items-center justify-center rounded-md px-2.5 transition-colors focus-visible:ring-2 focus-visible:outline-none"
              @click="clearSearch"
            >
              <X class="size-4" aria-hidden="true" />
            </button>
          </div>

          <div v-if="isAdmin" class="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              class="h-9 gap-1.5 border-white/15 bg-white/[0.03] hover:bg-white/[0.08]"
              @click="printEditor.openCreateFolder(currentRealFolderId)"
            >
              <FolderPlus class="size-4" aria-hidden="true" />
              <span class="hidden sm:inline">Папка</span>
            </Button>
            <Button
              type="button"
              size="sm"
              class="h-9 gap-1.5"
              @click="printEditor.openCreate(currentRealFolderId)"
            >
              <Plus class="size-4" aria-hidden="true" />
              <span>Добавить принт</span>
            </Button>
          </div>
        </div>
      </div>

      <div
        v-if="selectedFolderId === undefined && folderTree.length > 0"
        class="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5 xl:hidden"
      >
        <button
          type="button"
          aria-current="page"
          class="text-foreground inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-white/20 bg-white/12 px-3 text-xs font-medium"
        >
          <span>Все</span>
          <span v-if="!isCatalogTotalsLoading" class="text-foreground/75 tabular-nums">
            {{ catalogTotalCount }}
          </span>
        </button>

        <button
          v-for="node in folderTree"
          :key="node.folder.id"
          type="button"
          class="text-muted-foreground hover:text-foreground inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 text-xs transition-colors hover:border-white/20 hover:bg-white/[0.07]"
          @mouseenter="prefetchFolder(node.folder.id)"
          @focusin="prefetchFolder(node.folder.id)"
          @click="navigateFolder(node.folder.id)"
        >
          <Folder class="size-3.5 shrink-0" aria-hidden="true" />
          <span>{{ node.folder.name }}</span>
          <span class="text-muted-foreground/80 tabular-nums">{{ node.totalPrintCount }}</span>
        </button>
      </div>

      <div v-else-if="childFolders.length > 0" class="flex flex-wrap items-center gap-1.5">
        <button
          v-for="sub in childFolders"
          :key="sub.id"
          type="button"
          class="text-foreground inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-3 text-xs transition-colors hover:border-white/25 hover:bg-white/[0.09]"
          @mouseenter="prefetchFolder(sub.id)"
          @focusin="prefetchFolder(sub.id)"
          @click="navigateFolder(sub.id)"
        >
          <Folder class="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
          <span>{{ sub.name }}</span>
          <span class="text-muted-foreground tabular-nums">
            {{ totalCountByFolderId.get(sub.id) ?? sub.printCount }}
          </span>
        </button>

        <button
          v-if="currentFolder && currentFolder.printCount > 0"
          type="button"
          :aria-pressed="!includeSubfolders"
          class="inline-flex h-8 cursor-pointer items-center rounded-full border px-3 text-xs transition-colors"
          :class="
            !includeSubfolders
              ? 'text-foreground border-white/25 bg-white/12 font-medium'
              : 'text-muted-foreground hover:text-foreground border-transparent hover:bg-white/[0.06]'
          "
          @mouseenter="prefetchFolder(selectedFolderId, !includeSubfolders)"
          @focusin="prefetchFolder(selectedFolderId, !includeSubfolders)"
          @click="toggleIncludeSubfolders(!includeSubfolders)"
        >
          Только в этой папке
        </button>
      </div>
    </header>

    <section v-if="isPrintsLoading" aria-busy="true" class="flex min-w-0 flex-1 flex-col">
      <h2 class="sr-only">Список принтов</h2>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        <div
          v-for="n in 8"
          :key="n"
          class="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.025]"
        >
          <Skeleton class="aspect-[4/3] w-full rounded-none" />
          <div class="flex flex-col gap-2.5 p-3">
            <Skeleton class="h-4 w-4/5" />
            <Skeleton class="h-3.5 w-1/2" />
            <div class="mt-1 flex items-center justify-between border-t border-white/[0.07] pt-2.5">
              <Skeleton class="h-4 w-16" />
              <Skeleton class="h-4 w-12" />
            </div>
          </div>
        </div>
      </div>
    </section>

    <section v-else-if="sectionState.showPrintsSection" class="flex min-w-0 flex-1 flex-col">
      <h2 class="sr-only">Список принтов</h2>

      <div
        v-if="prints.length === 0 && !printsError"
        class="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] px-6 py-16 text-center"
      >
        <div
          class="text-muted-foreground flex size-11 items-center justify-center rounded-full border border-white/10 bg-white/[0.04]"
        >
          <SearchX v-if="hasSearch" class="size-5" aria-hidden="true" />
          <Box v-else class="size-5" aria-hidden="true" />
        </div>
        <div class="flex flex-col gap-1">
          <p class="text-foreground text-sm font-medium">
            {{ sectionState.emptyTitle }}
          </p>
          <p class="text-muted-foreground max-w-md text-xs">
            {{ sectionState.emptyDescription }}
          </p>
        </div>

        <Button
          v-if="hasSearch"
          type="button"
          variant="outline"
          size="sm"
          class="mt-1 h-8 gap-1.5 text-xs"
          @click="clearSearch"
        >
          <RotateCcw class="size-3.5" aria-hidden="true" />
          <span>Сбросить поиск</span>
        </Button>

        <Button
          v-else-if="isAdmin"
          type="button"
          size="sm"
          class="mt-1 h-8 gap-1.5 text-xs"
          @click="printEditor.openCreate(currentRealFolderId)"
        >
          <Plus class="size-3.5" aria-hidden="true" />
          <span>Добавить принт</span>
        </Button>
      </div>

      <div v-else class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        <PrintCard
          v-for="item in prints"
          :key="item.id"
          :item="item"
          :is-admin="isAdmin"
          :folder-name="
            showFolderBadgeOnCards && item.folderId
              ? folderById.get(item.folderId)?.name
              : undefined
          "
          @open="openPrintDetail"
          @edit="printEditor.openEdit"
        />
      </div>
    </section>

    <PrintDetailDialog
      v-model:open="isDetailOpen"
      :item="activePrint"
      :folders="folders"
      :is-admin="isAdmin"
      @edit="printEditor.openEdit"
      @navigate-folder="navigateFolder"
      @prefetch-folder="prefetchFolder"
    />
  </div>
</template>

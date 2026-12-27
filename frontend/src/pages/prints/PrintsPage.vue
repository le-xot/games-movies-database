<script setup lang="ts">
import { Box, ChevronRight, Folder, FolderPlus, Pencil, Plus, Search, Trash2 } from '@lucide/vue'
import { refDebounced } from '@vueuse/core'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import PrintCard from '@/pages/prints/components/PrintCard.vue'
import PrintDetailDialog from '@/pages/prints/components/PrintDetailDialog.vue'
import PrintFolderDialog from '@/pages/prints/components/PrintFolderDialog.vue'
import PrintFolderMobilePicker from '@/pages/prints/components/PrintFolderMobilePicker.vue'
import PrintFolderTree from '@/pages/prints/components/PrintFolderTree.vue'
import PrintFormDialog from '@/pages/prints/components/PrintFormDialog.vue'
import {
  buildFolderTree,
  getChildFolders,
  getFolderBreadcrumbs,
} from '@/pages/prints/composables/print-tree'
import {
  usePrintsFolders,
  usePrintsList,
  usePrintsMutations,
} from '@/pages/prints/composables/use-prints-data'
import { useConfirmDialog } from '@/stores/use-confirm-dialog'
import { useUser } from '@/stores/use-user'
import { parseApiError } from '@/utils/api-error'
import { pluralRu } from '@/utils/plural-ru'
import type { PrintFolderDto, PrintItemDto } from '@/lib/api'

const PRINT_FORMS = ['принт', 'принта', 'принтов'] as const
const FOLDER_FORMS = ['папка', 'папки', 'папок'] as const

const route = useRoute()
const router = useRouter()
const userStore = useUser()
const confirmDialog = useConfirmDialog()

const isAdmin = computed(() => userStore.isRealAdmin)

function parseQueryString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim().length > 0) return value.trim()
  if (Array.isArray(value) && typeof value[0] === 'string' && value[0].trim().length > 0) {
    return value[0].trim()
  }
  return undefined
}

const selectedFolderId = computed<string | undefined>(() => parseQueryString(route.query.folder))
const includeSubfolders = computed<boolean>(() => parseQueryString(route.query.recursive) === '1')
const activePrintId = computed<string | undefined>(() => parseQueryString(route.query.print))

const searchInput = ref('')
const debouncedSearch = refDebounced(searchInput, 220)

const {
  folders,
  isInitialLoading: isFoldersLoading,
  error: foldersError,
  refetch: refetchFolders,
} = usePrintsFolders()

const {
  prints,
  isInitialLoading: isPrintsLoading,
  error: printsError,
  refetch: refetchPrints,
} = usePrintsList(() => ({
  folderId: selectedFolderId.value,
  includeSubfolders: includeSubfolders.value,
  search: debouncedSearch.value,
}))

const mutations = usePrintsMutations()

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

const breadcrumbs = computed(() => getFolderBreadcrumbs(folders.value, currentRealFolderId.value))

const childFolders = computed(() => {
  if (debouncedSearch.value.trim() !== '') return []
  return getChildFolders(folders.value, currentRealFolderId.value)
})

const expandedFolderIds = ref<Set<string>>(new Set())

// Автоматически раскрываем путь до активной папки в дереве.
watch(
  breadcrumbs,
  (crumbs) => {
    if (crumbs.length === 0) return
    const next = new Set(expandedFolderIds.value)
    for (const crumb of crumbs) {
      next.add(crumb.id)
    }
    expandedFolderIds.value = next
  },
  { immediate: true },
)

// Если в URL передан удалённый folderId — мягко возвращаемся в «Все принты».
watch([() => folders.value, selectedFolderId, isFoldersLoading], ([list, id, loading]) => {
  if (loading || !id || id === 'root') return
  if (list.length > 0 && !list.some((folder) => folder.id === id)) {
    void navigateFolder(undefined)
  }
})

const activePrint = computed<PrintItemDto | null>(() => {
  const id = activePrintId.value
  if (!id) return null
  return prints.value.find((item) => item.id === id) ?? lastOpenedPrint.value
})

const lastOpenedPrint = ref<PrintItemDto | null>(null)
watch(
  [prints, activePrintId],
  ([list, id]) => {
    if (!id) {
      lastOpenedPrint.value = null
      return
    }
    const found = list.find((item) => item.id === id)
    if (found) lastOpenedPrint.value = found
  },
  { immediate: true },
)

const isDetailOpen = computed({
  get: () => activePrint.value !== null,
  set: (value: boolean) => {
    if (!value) {
      void closePrintDetail()
    }
  },
})

const showFolderBadgeOnCards = computed(
  () =>
    selectedFolderId.value === undefined ||
    includeSubfolders.value ||
    debouncedSearch.value.trim() !== '',
)

const folderDialogOpen = ref(false)
const editingFolder = ref<PrintFolderDto | null>(null)
const folderDialogParentId = ref<string | null>(null)
const folderDialogError = ref('')

const printDialogOpen = ref(false)
const editingPrint = ref<PrintItemDto | null>(null)
const printDialogError = ref('')

const isFolderSubmitting = computed(
  () => mutations.createFolder.isLoading.value || mutations.updateFolder.isLoading.value,
)
const isPrintSubmitting = computed(
  () => mutations.createPrint.isLoading.value || mutations.updatePrint.isLoading.value,
)

function buildQuery(updates: {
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

async function navigateFolder(folderId: string | undefined) {
  await router.replace({
    query: buildQuery({
      folder: folderId,
      recursive: folderId ? includeSubfolders.value : false,
      print: undefined,
    }),
  })
}

async function toggleIncludeSubfolders(checked: boolean) {
  await router.replace({
    query: buildQuery({
      folder: selectedFolderId.value,
      recursive: checked,
      print: activePrintId.value,
    }),
  })
}

function toggleExpandFolder(folderId: string) {
  const next = new Set(expandedFolderIds.value)
  if (next.has(folderId)) next.delete(folderId)
  else next.add(folderId)
  expandedFolderIds.value = next
}

async function openPrintDetail(item: PrintItemDto) {
  lastOpenedPrint.value = item
  await router.replace({
    query: buildQuery({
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
    query: buildQuery({
      folder: selectedFolderId.value,
      recursive: includeSubfolders.value,
      print: undefined,
    }),
  })
}

function openCreateFolderDialog(parentId: string | null = currentRealFolderId.value) {
  editingFolder.value = null
  folderDialogParentId.value = parentId
  folderDialogError.value = ''
  folderDialogOpen.value = true
}

function openEditFolderDialog(folder: PrintFolderDto) {
  editingFolder.value = folder
  folderDialogParentId.value = folder.parentId
  folderDialogError.value = ''
  folderDialogOpen.value = true
}

async function handleFolderSubmit(payload: {
  name: string
  parentId: string | null
  sortOrder: number
}) {
  folderDialogError.value = ''
  try {
    if (editingFolder.value) {
      await mutations.updateFolder.mutateAsync({
        id: editingFolder.value.id,
        ...payload,
      })
      toast.success('Папка обновлена')
    } else {
      await mutations.createFolder.mutateAsync(payload)
      toast.success('Папка создана')
    }
    folderDialogOpen.value = false
  } catch (error) {
    folderDialogError.value = await parseApiError(error, 'Не удалось сохранить папку')
  }
}

function requestDeleteFolder(folder: PrintFolderDto) {
  confirmDialog.openConfirm({
    title: `Удалить папку «${folder.name}»?`,
    description:
      'Удалить можно только пустую папку. Если внутри есть подпапки или карточки, сначала переместите или удалите их.',
    confirmLabel: 'Удалить',
    destructive: true,
    onConfirm: async () => {
      try {
        await mutations.deleteFolder.mutateAsync(folder.id)
        if (selectedFolderId.value === folder.id) {
          await navigateFolder(folder.parentId ?? 'root')
        }
        toast.success('Папка удалена')
      } catch (error) {
        toast.error(await parseApiError(error, 'Не удалось удалить папку'))
      }
    },
  })
}

function openCreatePrintDialog() {
  editingPrint.value = null
  printDialogError.value = ''
  printDialogOpen.value = true
}

function openEditPrintDialog(item: PrintItemDto) {
  editingPrint.value = item
  printDialogError.value = ''
  printDialogOpen.value = true
}

async function handlePrintSubmit(payload: {
  title: string
  description: string | null
  sourceUrl: string | null
  folderId: string | null
}) {
  printDialogError.value = ''
  try {
    if (editingPrint.value) {
      const updated = await mutations.updatePrint.mutateAsync({
        id: editingPrint.value.id,
        ...payload,
      })
      if (lastOpenedPrint.value?.id === updated.id) {
        lastOpenedPrint.value = updated
      }
      toast.success('Карточка обновлена')
      printDialogOpen.value = false
    } else {
      const created = await mutations.createPrint.mutateAsync(payload)
      toast.success('Карточка создана')
      printDialogOpen.value = false
      await openPrintDetail(created)
    }
  } catch (error) {
    printDialogError.value = await parseApiError(error, 'Не удалось сохранить карточку')
  }
}

function requestDeletePrint(item: PrintItemDto) {
  confirmDialog.openConfirm({
    title: `Удалить «${item.title}»?`,
    description: 'Карточка, все её обложки и билд-файлы будут удалены безвозвратно.',
    confirmLabel: 'Удалить',
    destructive: true,
    onConfirm: async () => {
      try {
        await mutations.deletePrint.mutateAsync(item.id)
        if (activePrintId.value === item.id) {
          await closePrintDetail()
        }
        toast.success('Карточка удалена')
      } catch (error) {
        toast.error(await parseApiError(error, 'Не удалось удалить карточку'))
      }
    },
  })
}

async function handleUploadCover(printId: string, file: File) {
  const cover = await mutations.uploadCover.mutateAsync({ printId, file })
  if (lastOpenedPrint.value?.id === printId) {
    lastOpenedPrint.value = {
      ...lastOpenedPrint.value,
      covers: [...lastOpenedPrint.value.covers, cover],
    }
  }
  return cover
}

async function handleReorderCovers(printId: string, coverIds: string[]) {
  const covers = await mutations.reorderCovers.mutateAsync({ printId, coverIds })
  if (lastOpenedPrint.value?.id === printId) {
    lastOpenedPrint.value = {
      ...lastOpenedPrint.value,
      covers,
    }
  }
  return covers
}

async function handleDeleteCover(printId: string, coverId: string) {
  await mutations.deleteCover.mutateAsync({ printId, coverId })
  if (lastOpenedPrint.value?.id === printId) {
    lastOpenedPrint.value = {
      ...lastOpenedPrint.value,
      covers: lastOpenedPrint.value.covers.filter((c) => c.id !== coverId),
    }
  }
}

async function handleUploadFile(printId: string, file: File) {
  const uploaded = await mutations.uploadFile.mutateAsync({ printId, file })
  if (lastOpenedPrint.value?.id === printId) {
    lastOpenedPrint.value = {
      ...lastOpenedPrint.value,
      files: [...lastOpenedPrint.value.files, uploaded],
    }
  }
  return uploaded
}

async function handleDeleteFile(printId: string, fileId: string) {
  await mutations.deleteFile.mutateAsync({ printId, fileId })
  if (lastOpenedPrint.value?.id === printId) {
    lastOpenedPrint.value = {
      ...lastOpenedPrint.value,
      files: lastOpenedPrint.value.files.filter((f) => f.id !== fileId),
    }
  }
}

function retryLoad() {
  if (foldersError.value) void refetchFolders()
  if (printsError.value) void refetchPrints()
}

const currentFolderSummary = computed(() => {
  const parts: string[] = []
  if (childFolders.value.length > 0) {
    parts.push(`${childFolders.value.length} ${pluralRu(childFolders.value.length, FOLDER_FORMS)}`)
  }
  if (!isPrintsLoading.value) {
    parts.push(`${prints.value.length} ${pluralRu(prints.value.length, PRINT_FORMS)}`)
  }
  return parts.join(' · ')
})
</script>

<template>
  <div class="flex flex-col gap-5">
    <header class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div class="flex flex-col gap-1">
        <div class="flex items-center gap-2.5">
          <Box class="size-6 shrink-0 text-sky-400" aria-hidden="true" />
          <h1 class="text-2xl font-semibold tracking-tight">3D-мастерская</h1>
        </div>
        <p class="text-muted-foreground text-sm">
          Коллекция 3D-принтов с папками, галереей обложек и билд-файлами для скачивания.
        </p>
      </div>

      <div v-if="isAdmin" class="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          class="gap-1.5 border-white/15 bg-white/[0.03] hover:bg-white/[0.08]"
          @click="openCreateFolderDialog(currentRealFolderId)"
        >
          <FolderPlus class="size-4 text-sky-400" aria-hidden="true" />
          <span>Новая папка</span>
        </Button>
        <Button
          size="sm"
          class="gap-1.5 bg-sky-500 text-black hover:bg-sky-400"
          @click="openCreatePrintDialog"
        >
          <Plus class="size-4" aria-hidden="true" />
          <span>Добавить принт</span>
        </Button>
      </div>
    </header>

    <div
      class="border-border flex flex-col gap-3 rounded-xl border bg-white/[0.02] p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"
    >
      <nav aria-label="Текущий путь" class="flex min-w-0 flex-wrap items-center gap-1 text-sm">
        <button
          type="button"
          class="cursor-pointer rounded-md px-2 py-1 transition-colors"
          :class="
            selectedFolderId === undefined
              ? 'bg-sky-500/15 font-medium text-sky-200'
              : 'text-muted-foreground hover:text-foreground hover:bg-white/[0.06]'
          "
          @click="navigateFolder(undefined)"
        >
          Все принты
        </button>

        <template v-if="selectedFolderId !== undefined">
          <ChevronRight class="text-muted-foreground/50 size-4 shrink-0" aria-hidden="true" />
          <button
            type="button"
            class="cursor-pointer rounded-md px-2 py-1 transition-colors"
            :class="
              selectedFolderId === 'root'
                ? 'bg-sky-500/15 font-medium text-sky-200'
                : 'text-muted-foreground hover:text-foreground hover:bg-white/[0.06]'
            "
            @click="navigateFolder('root')"
          >
            Корень
          </button>
        </template>

        <template v-for="(crumb, index) in breadcrumbs" :key="crumb.id">
          <ChevronRight class="text-muted-foreground/50 size-4 shrink-0" aria-hidden="true" />
          <button
            type="button"
            class="max-w-48 cursor-pointer truncate rounded-md px-2 py-1 transition-colors"
            :class="
              index === breadcrumbs.length - 1
                ? 'bg-sky-500/15 font-medium text-sky-200'
                : 'text-muted-foreground hover:text-foreground hover:bg-white/[0.06]'
            "
            @click="navigateFolder(crumb.id)"
          >
            {{ crumb.name }}
          </button>
        </template>

        <span
          v-if="currentFolderSummary"
          class="text-muted-foreground ml-1.5 hidden text-xs md:inline"
        >
          {{ currentFolderSummary }}
        </span>
      </nav>

      <div class="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-3">
        <label
          v-if="selectedFolderId !== undefined"
          class="flex cursor-pointer items-center gap-2 text-xs select-none"
        >
          <Switch :model-value="includeSubfolders" @update:model-value="toggleIncludeSubfolders" />
          <span class="text-muted-foreground">Включая вложенные</span>
        </label>

        <div class="relative sm:w-60">
          <Search
            class="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            v-model="searchInput"
            type="search"
            placeholder="Поиск по названию и описанию"
            aria-label="Поиск по названию и описанию"
            class="h-9 pl-9"
          />
        </div>
      </div>
    </div>

    <PrintFolderMobilePicker
      :folders="folders"
      :selected-folder-id="selectedFolderId"
      @select="navigateFolder"
    />

    <div class="flex min-w-0 flex-col gap-6 lg:flex-row">
      <PrintFolderTree
        :tree="folderTree"
        :selected-folder-id="selectedFolderId"
        :expanded-ids="expandedFolderIds"
        :is-loading="isFoldersLoading"
        :is-admin="isAdmin"
        @select="navigateFolder"
        @toggle-expand="toggleExpandFolder"
        @create-folder="openCreateFolderDialog"
        @edit-folder="openEditFolderDialog"
        @delete-folder="requestDeleteFolder"
      />

      <section class="flex min-w-0 flex-1 flex-col gap-6">
        <ErrorRetry
          v-if="foldersError || printsError"
          message="Не удалось загрузить данные 3D-мастерской"
          @retry="retryLoad"
        />

        <div v-if="childFolders.length > 0" class="flex flex-col gap-2.5">
          <h2 class="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
            Папки
          </h2>

          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            <div
              v-for="folder in childFolders"
              :key="folder.id"
              class="border-border group flex items-center gap-3 rounded-xl border bg-white/[0.025] px-3.5 py-3 transition-colors hover:border-sky-500/35 hover:bg-white/[0.05]"
            >
              <button
                type="button"
                class="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                @click="navigateFolder(folder.id)"
              >
                <div
                  class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-sky-500/12 text-sky-400"
                >
                  <Folder class="size-4.5" aria-hidden="true" />
                </div>
                <div class="flex min-w-0 flex-1 flex-col">
                  <span class="truncate text-sm font-medium group-hover:text-sky-200">
                    {{ folder.name }}
                  </span>
                  <span class="text-muted-foreground text-xs">
                    {{ totalCountByFolderId.get(folder.id) ?? folder.printCount }}
                    {{
                      pluralRu(
                        totalCountByFolderId.get(folder.id) ?? folder.printCount,
                        PRINT_FORMS,
                      )
                    }}
                  </span>
                </div>
              </button>

              <div v-if="isAdmin" class="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  title="Изменить папку"
                  aria-label="Изменить папку"
                  class="text-muted-foreground hover:text-foreground inline-flex size-7 cursor-pointer items-center justify-center rounded-md hover:bg-white/[0.08]"
                  @click.stop="openEditFolderDialog(folder)"
                >
                  <Pencil class="size-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  title="Удалить папку"
                  aria-label="Удалить папку"
                  class="text-muted-foreground inline-flex size-7 cursor-pointer items-center justify-center rounded-md hover:bg-red-500/15 hover:text-red-400"
                  @click.stop="requestDeleteFolder(folder)"
                >
                  <Trash2 class="size-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>

        <div class="flex flex-col gap-2.5">
          <h2
            v-if="childFolders.length > 0"
            class="text-muted-foreground text-xs font-semibold tracking-wider uppercase"
          >
            Принты
          </h2>

          <div v-if="isPrintsLoading" class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Skeleton
              v-for="n in 6"
              :key="n"
              class="aspect-[4/3.6] w-full rounded-xl"
              aria-hidden="true"
            />
          </div>

          <div
            v-else-if="prints.length === 0 && !printsError"
            class="border-border flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-white/[0.015] px-6 py-14 text-center"
          >
            <div
              class="flex size-12 items-center justify-center rounded-xl bg-sky-500/10 text-sky-400"
            >
              <Box class="size-6" aria-hidden="true" />
            </div>
            <div class="flex flex-col gap-1">
              <p class="text-base font-medium">
                {{
                  debouncedSearch.trim() !== ''
                    ? 'По вашему запросу ничего не нашлось'
                    : 'Здесь пока нет карточек'
                }}
              </p>
              <p class="text-muted-foreground max-w-md text-sm">
                {{
                  debouncedSearch.trim() !== ''
                    ? 'Попробуйте другой запрос или очистите фильтр поиска.'
                    : selectedFolderId !== undefined && !includeSubfolders
                      ? 'В этой папке пока пусто — попробуйте включить «Включая вложенные» или заглянуть в подпапки.'
                      : 'Добавьте первую карточку 3D-принта, чтобы начать коллекцию.'
                }}
              </p>
            </div>
            <Button
              v-if="isAdmin && debouncedSearch.trim() === ''"
              size="sm"
              class="mt-1 gap-1.5 bg-sky-500 text-black hover:bg-sky-400"
              @click="openCreatePrintDialog"
            >
              <Plus class="size-4" aria-hidden="true" />
              <span>Добавить принт</span>
            </Button>
          </div>

          <div v-else class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <PrintCard
              v-for="item in prints"
              :key="item.id"
              :item="item"
              :folder-name="
                showFolderBadgeOnCards && item.folderId
                  ? folderById.get(item.folderId)?.name
                  : undefined
              "
              @open="openPrintDetail"
            />
          </div>
        </div>
      </section>
    </div>

    <PrintFolderDialog
      v-if="isAdmin"
      v-model:open="folderDialogOpen"
      :folder="editingFolder"
      :default-parent-id="folderDialogParentId"
      :folders="folders"
      :is-submitting="isFolderSubmitting"
      :error-message="folderDialogError"
      @submit="handleFolderSubmit"
    />

    <PrintFormDialog
      v-if="isAdmin"
      v-model:open="printDialogOpen"
      :item="editingPrint"
      :default-folder-id="currentRealFolderId"
      :folders="folders"
      :is-submitting="isPrintSubmitting"
      :error-message="printDialogError"
      @submit="handlePrintSubmit"
    />

    <PrintDetailDialog
      v-model:open="isDetailOpen"
      :item="activePrint"
      :folders="folders"
      :is-admin="isAdmin"
      :on-upload-cover="handleUploadCover"
      :on-reorder-covers="handleReorderCovers"
      :on-delete-cover="handleDeleteCover"
      :on-upload-file="handleUploadFile"
      :on-delete-file="handleDeleteFile"
      @edit="openEditPrintDialog"
      @delete="requestDeletePrint"
      @navigate-folder="navigateFolder"
    />
  </div>
</template>

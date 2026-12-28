<script setup lang="ts">
import {
  ArrowLeft,
  ArrowRight,
  Box,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileArchive,
  Folder,
  ImagePlus,
  Loader2,
  Pencil,
  Star,
  Trash2,
  Upload,
} from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Separator } from '@/components/ui/separator'
import {
  formatFileSize,
  formatSourceHost,
  getFolderBreadcrumbs,
} from '@/pages/prints/composables/print-tree'
import { useConfirmDialog } from '@/stores/use-confirm-dialog'
import { parseApiError } from '@/utils/api-error'
import type { PrintCoverDto, PrintFileDto, PrintFolderDto, PrintItemDto } from '@/lib/api'

const ACCEPTED_BUILD_FILES = '.3mf,.stl,.step,.stp,.obj,.gcode,.zip'

const props = defineProps<{
  open: boolean
  item: PrintItemDto | null
  folders: PrintFolderDto[]
  isAdmin: boolean
  onUploadCover: (printId: string, file: File) => Promise<PrintCoverDto>
  onReorderCovers: (printId: string, coverIds: string[]) => Promise<PrintCoverDto[]>
  onDeleteCover: (printId: string, coverId: string) => Promise<void>
  onUploadFile: (printId: string, file: File) => Promise<PrintFileDto>
  onDeleteFile: (printId: string, fileId: string) => Promise<void>
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  edit: [item: PrintItemDto]
  delete: [item: PrintItemDto]
  navigateFolder: [folderId: string | undefined]
  prefetchFolder: [folderId: string | undefined]
}>()

const confirmDialog = useConfirmDialog()

const activeCoverIndex = ref(0)
const coverInput = ref<HTMLInputElement>()
const buildFileInput = ref<HTMLInputElement>()
const isUploadingCover = ref(false)
const isReorderingCovers = ref(false)
const deletingCoverId = ref<string | null>(null)
const isUploadingFile = ref(false)
const deletingFileId = ref<string | null>(null)

const covers = computed(() => props.item?.covers ?? [])
const files = computed(() => props.item?.files ?? [])

const activeCover = computed<PrintCoverDto | null>(() => {
  if (covers.value.length === 0) return null
  const clamped = Math.min(Math.max(activeCoverIndex.value, 0), covers.value.length - 1)
  return covers.value[clamped] ?? null
})

const breadcrumbs = computed(() =>
  props.item ? getFolderBreadcrumbs(props.folders, props.item.folderId) : [],
)

const totalFilesSize = computed(() => files.value.reduce((sum, file) => sum + file.sizeBytes, 0))

watch(
  () => props.item?.id,
  () => {
    activeCoverIndex.value = 0
  },
)

watch(
  () => covers.value.length,
  (len) => {
    if (len === 0) {
      activeCoverIndex.value = 0
    } else if (activeCoverIndex.value >= len) {
      activeCoverIndex.value = len - 1
    }
  },
)

function prevCover() {
  if (covers.value.length <= 1) return
  activeCoverIndex.value =
    activeCoverIndex.value === 0 ? covers.value.length - 1 : activeCoverIndex.value - 1
}

function nextCover() {
  if (covers.value.length <= 1) return
  activeCoverIndex.value = (activeCoverIndex.value + 1) % covers.value.length
}

function triggerCoverPicker() {
  if (isUploadingCover.value) return
  coverInput.value?.click()
}

function triggerBuildFilePicker() {
  if (isUploadingFile.value) return
  buildFileInput.value?.click()
}

async function handleCoverFilesChange(event: Event) {
  const input = event.target as HTMLInputElement
  const selected = Array.from(input.files ?? [])
  const current = props.item
  if (!current || selected.length === 0) return

  isUploadingCover.value = true
  try {
    let uploaded = 0
    for (const file of selected) {
      await props.onUploadCover(current.id, file)
      uploaded += 1
    }
    toast.success(uploaded === 1 ? 'Обложка загружена' : `Загружено обложек: ${uploaded}`)
  } catch (error) {
    toast.error(await parseApiError(error, 'Не удалось загрузить обложку'))
  } finally {
    isUploadingCover.value = false
    if (coverInput.value) coverInput.value.value = ''
  }
}

async function applyCoverOrder(nextOrder: string[], nextActiveIndex: number): Promise<boolean> {
  const current = props.item
  if (!current || isReorderingCovers.value) return false

  isReorderingCovers.value = true
  try {
    await props.onReorderCovers(current.id, nextOrder)
    activeCoverIndex.value = nextActiveIndex
    return true
  } catch (error) {
    toast.error(await parseApiError(error, 'Не удалось изменить порядок обложек'))
    return false
  } finally {
    isReorderingCovers.value = false
  }
}

async function makeActiveCoverMain() {
  const currentCover = activeCover.value
  if (!currentCover || activeCoverIndex.value === 0) return
  const rest = covers.value.filter((cover) => cover.id !== currentCover.id).map((cover) => cover.id)
  if (await applyCoverOrder([currentCover.id, ...rest], 0)) {
    toast.success('Главная обложка обновлена')
  }
}

async function shiftActiveCover(delta: -1 | 1) {
  const idx = activeCoverIndex.value
  const targetIdx = idx + delta
  if (targetIdx < 0 || targetIdx >= covers.value.length) return
  const ids = covers.value.map((cover) => cover.id)
  const moved = ids[idx]
  const swapped = ids[targetIdx]
  if (!moved || !swapped) return
  ids[idx] = swapped
  ids[targetIdx] = moved
  await applyCoverOrder(ids, targetIdx)
}

function requestDeleteCover(cover: PrintCoverDto) {
  const current = props.item
  if (!current) return

  confirmDialog.openConfirm({
    title: 'Удалить обложку?',
    description: 'Изображение будет удалено из хранилища без возможности восстановления.',
    confirmLabel: 'Удалить',
    destructive: true,
    onConfirm: async () => {
      deletingCoverId.value = cover.id
      try {
        await props.onDeleteCover(current.id, cover.id)
        toast.success('Обложка удалена')
      } catch (error) {
        toast.error(await parseApiError(error, 'Не удалось удалить обложку'))
      } finally {
        deletingCoverId.value = null
      }
    },
  })
}

async function handleBuildFilesChange(event: Event) {
  const input = event.target as HTMLInputElement
  const selected = Array.from(input.files ?? [])
  const current = props.item
  if (!current || selected.length === 0) return

  isUploadingFile.value = true
  try {
    let uploaded = 0
    for (const file of selected) {
      await props.onUploadFile(current.id, file)
      uploaded += 1
    }
    toast.success(uploaded === 1 ? 'Файл загружен' : `Загружено файлов: ${uploaded}`)
  } catch (error) {
    toast.error(await parseApiError(error, 'Не удалось загрузить файл'))
  } finally {
    isUploadingFile.value = false
    if (buildFileInput.value) buildFileInput.value.value = ''
  }
}

function requestDeleteFile(file: PrintFileDto) {
  const current = props.item
  if (!current) return

  confirmDialog.openConfirm({
    title: 'Удалить файл?',
    description: `Файл «${file.fileName}» будет удалён из хранилища.`,
    confirmLabel: 'Удалить',
    destructive: true,
    onConfirm: async () => {
      deletingFileId.value = file.id
      try {
        await props.onDeleteFile(current.id, file.id)
        toast.success('Файл удалён')
      } catch (error) {
        toast.error(await parseApiError(error, 'Не удалось удалить файл'))
      } finally {
        deletingFileId.value = null
      }
    },
  })
}

function jumpToFolder(folderId: string | undefined) {
  emit('navigateFolder', folderId)
}
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent
      v-if="item"
      class="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl"
    >
      <div class="flex-1 overflow-y-auto p-5 sm:p-6">
        <DialogHeader class="gap-2 pr-8 text-left">
          <div class="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              class="text-muted-foreground hover:text-foreground inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 transition-colors hover:bg-white/[0.06]"
              @mouseenter="emit('prefetchFolder', 'root')"
              @focusin="emit('prefetchFolder', 'root')"
              @click="jumpToFolder('root')"
            >
              <Folder class="size-3.5 text-sky-400" aria-hidden="true" />
              <span>Корень</span>
            </button>
            <template v-for="crumb in breadcrumbs" :key="crumb.id">
              <span class="text-muted-foreground/50">/</span>
              <button
                type="button"
                class="text-muted-foreground hover:text-foreground cursor-pointer rounded px-1.5 py-0.5 transition-colors hover:bg-white/[0.06]"
                @mouseenter="emit('prefetchFolder', crumb.id)"
                @focusin="emit('prefetchFolder', crumb.id)"
                @click="jumpToFolder(crumb.id)"
              >
                {{ crumb.name }}
              </button>
            </template>
          </div>

          <DialogTitle class="text-xl leading-tight font-semibold tracking-tight sm:text-2xl">
            {{ item.title }}
          </DialogTitle>
          <DialogDescription class="sr-only">
            Подробная информация о 3D-принте, галерея обложек и билд-файлы для скачивания.
          </DialogDescription>
        </DialogHeader>

        <div class="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div class="flex flex-col gap-3 lg:col-span-7">
            <div
              class="border-border relative aspect-[4/3] w-full overflow-hidden rounded-xl border bg-black/60"
            >
              <img
                v-if="activeCover"
                :src="activeCover.url"
                :alt="item.title"
                class="size-full bg-black/80 object-contain"
              />
              <div
                v-else
                class="text-muted-foreground/50 flex size-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-sky-950/35 via-black/40 to-cyan-950/25"
              >
                <Box class="size-12 stroke-[1.5]" aria-hidden="true" />
                <span class="text-sm">Обложки пока не добавлены</span>
              </div>

              <template v-if="covers.length > 1">
                <button
                  type="button"
                  aria-label="Предыдущая обложка"
                  class="absolute top-1/2 left-2.5 inline-flex size-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-black/65 text-white/90 backdrop-blur-sm transition-colors hover:bg-black/85"
                  @click="prevCover"
                >
                  <ChevronLeft class="size-5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Следующая обложка"
                  class="absolute top-1/2 right-2.5 inline-flex size-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-black/65 text-white/90 backdrop-blur-sm transition-colors hover:bg-black/85"
                  @click="nextCover"
                >
                  <ChevronRight class="size-5" aria-hidden="true" />
                </button>
              </template>

              <div
                v-if="activeCover"
                class="pointer-events-none absolute top-2.5 left-2.5 flex items-center gap-1.5"
              >
                <span
                  v-if="activeCoverIndex === 0"
                  class="inline-flex items-center gap-1 rounded-md bg-sky-500/85 px-2 py-0.5 text-[0.6875rem] font-semibold text-black"
                >
                  <Star class="size-3 fill-current" aria-hidden="true" />
                  Главная
                </span>
                <span
                  v-if="covers.length > 1"
                  class="rounded-md bg-black/70 px-2 py-0.5 text-[0.6875rem] font-medium text-white/90 backdrop-blur-sm"
                >
                  {{ activeCoverIndex + 1 }} / {{ covers.length }}
                </span>
              </div>
            </div>

            <div v-if="covers.length > 1" class="flex gap-2 overflow-x-auto pb-1">
              <button
                v-for="(cover, index) in covers"
                :key="cover.id"
                type="button"
                class="relative aspect-[4/3] w-20 shrink-0 cursor-pointer overflow-hidden rounded-lg border transition-all"
                :class="
                  index === activeCoverIndex
                    ? 'border-sky-400 ring-2 ring-sky-500/35'
                    : 'border-border opacity-70 hover:opacity-100'
                "
                @click="activeCoverIndex = index"
              >
                <img :src="cover.url" alt="" class="size-full object-cover" />
              </button>
            </div>

            <div
              v-if="isAdmin"
              class="border-border flex flex-col gap-2.5 rounded-xl border bg-white/[0.025] p-3"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-1.5">
                  <input
                    ref="coverInput"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    multiple
                    class="hidden"
                    @change="handleCoverFilesChange"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    class="h-8 gap-1.5 border-sky-500/30 bg-sky-500/10 text-xs text-sky-200 hover:bg-sky-500/20 hover:text-sky-100"
                    :disabled="isUploadingCover"
                    @click="triggerCoverPicker"
                  >
                    <Loader2
                      v-if="isUploadingCover"
                      class="size-3.5 animate-spin"
                      aria-hidden="true"
                    />
                    <ImagePlus v-else class="size-3.5" aria-hidden="true" />
                    <span>{{ isUploadingCover ? 'Загружаем…' : 'Добавить обложку' }}</span>
                  </Button>

                  <template v-if="activeCover">
                    <Button
                      v-if="activeCoverIndex > 0"
                      size="sm"
                      variant="ghost"
                      class="h-8 gap-1 text-xs"
                      :disabled="isReorderingCovers"
                      @click="makeActiveCoverMain"
                    >
                      <Star class="size-3.5 text-sky-400" aria-hidden="true" />
                      <span>Сделать главной</span>
                    </Button>

                    <Button
                      v-if="covers.length > 1"
                      size="icon"
                      variant="ghost"
                      class="size-8"
                      title="Сдвинуть левее"
                      aria-label="Сдвинуть обложку левее"
                      :disabled="isReorderingCovers || activeCoverIndex === 0"
                      @click="shiftActiveCover(-1)"
                    >
                      <ArrowLeft class="size-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      v-if="covers.length > 1"
                      size="icon"
                      variant="ghost"
                      class="size-8"
                      title="Сдвинуть правее"
                      aria-label="Сдвинуть обложку правее"
                      :disabled="isReorderingCovers || activeCoverIndex === covers.length - 1"
                      @click="shiftActiveCover(1)"
                    >
                      <ArrowRight class="size-3.5" aria-hidden="true" />
                    </Button>
                  </template>
                </div>

                <Button
                  v-if="activeCover"
                  size="icon"
                  variant="ghost"
                  class="text-muted-foreground size-8 hover:bg-red-500/15 hover:text-red-400"
                  title="Удалить выбранную обложку"
                  aria-label="Удалить выбранную обложку"
                  :disabled="deletingCoverId === activeCover.id"
                  @click="requestDeleteCover(activeCover)"
                >
                  <Loader2
                    v-if="deletingCoverId === activeCover.id"
                    class="size-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  <Trash2 v-else class="size-3.5" aria-hidden="true" />
                </Button>
              </div>

              <p class="text-muted-foreground text-xs">
                Рекомендуемый формат обложки — <strong class="text-foreground/90">4:3</strong> (как
                на MakerWorld). Автоматически перекодируется в WebP до 1200×900.
              </p>
            </div>
          </div>

          <div class="flex flex-col gap-5 lg:col-span-5">
            <div class="flex flex-col gap-3">
              <div v-if="item.sourceUrl" class="flex">
                <a
                  :href="item.sourceUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-200 transition-colors hover:bg-sky-500/20 hover:text-sky-100"
                >
                  <ExternalLink class="size-3.5 shrink-0" aria-hidden="true" />
                  <span class="truncate">Источник: {{ formatSourceHost(item.sourceUrl) }}</span>
                </a>
              </div>

              <div v-if="item.description" class="flex flex-col gap-1.5">
                <h3 class="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
                  Заметка
                </h3>
                <p class="text-foreground/90 text-sm leading-relaxed whitespace-pre-wrap">
                  {{ item.description }}
                </p>
              </div>
              <p v-else class="text-muted-foreground text-sm">Заметка не добавлена.</p>
            </div>

            <Separator class="bg-white/[0.08]" />

            <div class="flex flex-col gap-3">
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-baseline gap-2">
                  <h3 class="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
                    Билд-файлы
                  </h3>
                  <span v-if="files.length > 0" class="text-muted-foreground text-xs">
                    {{ files.length }} · {{ formatFileSize(totalFilesSize) }}
                  </span>
                </div>

                <div v-if="isAdmin">
                  <input
                    ref="buildFileInput"
                    type="file"
                    :accept="ACCEPTED_BUILD_FILES"
                    multiple
                    class="hidden"
                    @change="handleBuildFilesChange"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    class="h-8 gap-1.5 border-sky-500/30 bg-sky-500/10 text-xs text-sky-200 hover:bg-sky-500/20 hover:text-sky-100"
                    :disabled="isUploadingFile"
                    @click="triggerBuildFilePicker"
                  >
                    <Loader2
                      v-if="isUploadingFile"
                      class="size-3.5 animate-spin"
                      aria-hidden="true"
                    />
                    <Upload v-else class="size-3.5" aria-hidden="true" />
                    <span>{{ isUploadingFile ? 'Загружаем…' : 'Загрузить файл' }}</span>
                  </Button>
                </div>
              </div>

              <p v-if="isAdmin" class="text-muted-foreground text-xs">
                Форматы: .3mf, .stl, .step, .stp, .obj, .gcode, .zip · до 50 МБ на файл.
              </p>

              <div
                v-if="files.length === 0"
                class="border-border text-muted-foreground flex flex-col items-center gap-1.5 rounded-xl border border-dashed bg-white/[0.015] px-4 py-6 text-center text-xs"
              >
                <FileArchive class="size-6 opacity-60" aria-hidden="true" />
                <span>Билд-файлы ещё не загружены</span>
              </div>

              <ul v-else class="flex flex-col gap-2">
                <li
                  v-for="file in files"
                  :key="file.id"
                  class="border-border flex items-center gap-2.5 rounded-lg border bg-white/[0.03] px-3 py-2.5"
                >
                  <Badge
                    variant="secondary"
                    class="shrink-0 px-1.5 py-0.5 text-[0.6875rem] font-semibold uppercase"
                    :class="
                      file.ext === '3mf'
                        ? 'border border-sky-500/35 bg-sky-500/15 text-sky-200'
                        : 'text-foreground/80 bg-white/[0.08]'
                    "
                  >
                    .{{ file.ext }}
                  </Badge>

                  <div class="flex min-w-0 flex-1 flex-col">
                    <span class="truncate text-sm font-medium" :title="file.fileName">
                      {{ file.fileName }}
                    </span>
                    <span class="text-muted-foreground text-xs">
                      {{ formatFileSize(file.sizeBytes) }}
                    </span>
                  </div>

                  <a
                    :href="file.downloadUrl"
                    :download="file.fileName"
                    class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-sky-500/30 bg-sky-500/15 px-2.5 text-xs font-medium text-sky-200 transition-colors hover:bg-sky-500/25 hover:text-sky-100"
                  >
                    <Download class="size-3.5" aria-hidden="true" />
                    <span class="hidden sm:inline">Скачать</span>
                  </a>

                  <Button
                    v-if="isAdmin"
                    size="icon"
                    variant="ghost"
                    class="text-muted-foreground size-8 shrink-0 hover:bg-red-500/15 hover:text-red-400"
                    :title="`Удалить ${file.fileName}`"
                    :aria-label="`Удалить ${file.fileName}`"
                    :disabled="deletingFileId === file.id"
                    @click="requestDeleteFile(file)"
                  >
                    <Loader2
                      v-if="deletingFileId === file.id"
                      class="size-3.5 animate-spin"
                      aria-hidden="true"
                    />
                    <Trash2 v-else class="size-3.5" aria-hidden="true" />
                  </Button>
                </li>
              </ul>
            </div>

            <template v-if="isAdmin">
              <Separator class="bg-white/[0.08]" />
              <div class="flex flex-wrap items-center justify-end gap-2">
                <Button variant="outline" size="sm" class="gap-1.5" @click="emit('edit', item)">
                  <Pencil class="size-3.5" aria-hidden="true" />
                  <span>Редактировать</span>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  class="gap-1.5 text-red-400 hover:bg-red-500/15 hover:text-red-300"
                  @click="emit('delete', item)"
                >
                  <Trash2 class="size-3.5" aria-hidden="true" />
                  <span>Удалить карточку</span>
                </Button>
              </div>
            </template>
          </div>
        </div>
      </div>
    </DialogContent>
  </Dialog>
</template>

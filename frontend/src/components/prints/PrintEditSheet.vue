<script setup lang="ts">
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Download,
  ExternalLink,
  FolderPlus,
  ImagePlus,
  Loader2,
  Star,
  Trash2,
  Upload,
  X,
} from '@lucide/vue'
import { storeToRefs } from 'pinia'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { formatBuildFileLabel, formatFileSize, formatFolderOptions } from '@/composables/print-tree'
import { usePrintDetail, usePrintsFolders, usePrintsMutations } from '@/composables/use-prints-data'
import { useConfirmDialog } from '@/stores/use-confirm-dialog'
import { usePrintEditor } from '@/stores/use-print-editor'
import { useUser } from '@/stores/use-user'
import { parseApiError } from '@/utils/api-error'
import { toSafeHttpUrl } from '@/utils/generate-watch-link'
import type { PrintCoverDto, PrintFileDto, PrintItemDto } from '@/lib/api'

const ROOT_VALUE = '__root__'
const ACCEPTED_COVERS = 'image/jpeg,image/png,image/webp,image/gif'
const ACCEPTED_BUILD_FILES = '.3mf,.stl,.step,.stp,.obj,.gcode,.zip'

interface QueuedCover {
  id: string
  file: File
  previewUrl: string
}

interface QueuedBuildFile {
  id: string
  file: File
  ext: string
}

const user = useUser()
const printEditor = usePrintEditor()
const confirmDialog = useConfirmDialog()
const { isOpen, mode, print, defaultFolderId } = storeToRefs(printEditor)
const { folders } = usePrintsFolders()
const mutations = usePrintsMutations()

const detailId = computed(() =>
  isOpen.value && mode.value === 'edit' ? print.value?.id : undefined,
)
const { print: fetchedDetail } = usePrintDetail(detailId)

watch(fetchedDetail, (fresh) => {
  if (fresh && mode.value === 'edit' && print.value?.id === fresh.id) {
    print.value = fresh
  }
})

const isCreating = computed(() => mode.value === 'create')
const folderOptions = computed(() => formatFolderOptions(folders.value))

const title = ref('')
const description = ref('')
const sourceUrl = ref('')
const folderValue = ref<string>(ROOT_VALUE)
const formError = ref('')

const queuedCovers = ref<QueuedCover[]>([])
const queuedFiles = ref<QueuedBuildFile[]>([])
const isDraggingCover = ref(false)
const isDraggingFile = ref(false)

const coverInput = ref<HTMLInputElement>()
const buildFileInput = ref<HTMLInputElement>()

const isSubmittingMeta = ref(false)
const coverProgressText = ref('')
const fileProgressText = ref('')
const isReorderingCovers = ref(false)
const deletingCoverId = ref<string | null>(null)
const deletingFileId = ref<string | null>(null)

let queueSeq = 0

function revokeQueuedCovers() {
  for (const entry of queuedCovers.value) {
    URL.revokeObjectURL(entry.previewUrl)
  }
  queuedCovers.value = []
}

onBeforeUnmount(revokeQueuedCovers)

watch(
  [isOpen, mode, () => print.value?.id, defaultFolderId],
  ([open]) => {
    if (!open) return
    formError.value = ''
    coverProgressText.value = ''
    fileProgressText.value = ''
    revokeQueuedCovers()
    queuedFiles.value = []

    if (mode.value === 'edit' && print.value) {
      title.value = print.value.title
      description.value = print.value.description ?? ''
      sourceUrl.value = print.value.sourceUrl ?? ''
      folderValue.value = print.value.folderId ?? ROOT_VALUE
    } else {
      title.value = ''
      description.value = ''
      sourceUrl.value = ''
      folderValue.value = defaultFolderId.value ?? ROOT_VALUE
    }
  },
  { immediate: true },
)

const covers = computed(() => print.value?.covers ?? [])
const files = computed(() => print.value?.files ?? [])

const resolvedFolderId = computed<string | null>(() =>
  folderValue.value === ROOT_VALUE ? null : folderValue.value,
)

const metaChanged = computed(() => {
  const item = print.value
  if (!item) return Boolean(title.value.trim())
  return (
    title.value.trim() !== item.title ||
    (description.value.trim() || null) !== (item.description ?? null) ||
    (sourceUrl.value.trim() || null) !== (item.sourceUrl ?? null) ||
    resolvedFolderId.value !== item.folderId
  )
})

const isBusy = computed(
  () =>
    isSubmittingMeta.value ||
    coverProgressText.value !== '' ||
    fileProgressText.value !== '' ||
    isReorderingCovers.value,
)

function handleOpenChange(open: boolean) {
  if (!open && !isSubmittingMeta.value) {
    printEditor.close()
  }
}

function handleFolderChange(value: unknown) {
  if (typeof value === 'string') folderValue.value = value
}

function extractExt(fileName: string): string {
  const idx = fileName.lastIndexOf('.')
  return idx > 0 ? fileName.slice(idx + 1).toLowerCase() : 'bin'
}

async function uploadCoversToPrint(target: PrintItemDto, selected: File[]): Promise<PrintItemDto> {
  let latest = target
  const failed: string[] = []

  for (let i = 0; i < selected.length; i += 1) {
    const file = selected[i]
    if (!file) continue
    coverProgressText.value = `Загружаем ${i + 1} / ${selected.length} (${file.name})…`
    try {
      const uploaded = await mutations.uploadCover.mutateAsync({ printId: latest.id, file })
      latest = {
        ...latest,
        covers: [...latest.covers, uploaded],
      }
      printEditor.syncPrint(latest)
    } catch (error) {
      const reason = await parseApiError(error, 'ошибка загрузки')
      failed.push(`${file.name}: ${reason}`)
    }
  }

  coverProgressText.value = ''
  if (failed.length > 0) {
    toast.error(`Не удалось загрузить: ${failed.join('; ')}`)
  } else if (selected.length > 0 && !isCreating.value) {
    toast.success(
      selected.length === 1 ? 'Обложка загружена' : `Загружено обложек: ${selected.length}`,
    )
  }
  return latest
}

async function uploadFilesToPrint(target: PrintItemDto, selected: File[]): Promise<PrintItemDto> {
  let latest = target
  const failed: string[] = []

  for (let i = 0; i < selected.length; i += 1) {
    const file = selected[i]
    if (!file) continue
    fileProgressText.value = `Загружаем ${i + 1} / ${selected.length} (${file.name})…`
    try {
      const uploaded = await mutations.uploadFile.mutateAsync({ printId: latest.id, file })
      latest = {
        ...latest,
        files: [...latest.files, uploaded],
      }
      printEditor.syncPrint(latest)
    } catch (error) {
      const reason = await parseApiError(error, 'ошибка загрузки')
      failed.push(`${file.name}: ${reason}`)
    }
  }

  fileProgressText.value = ''
  if (failed.length > 0) {
    toast.error(`Не удалось загрузить: ${failed.join('; ')}`)
  } else if (selected.length > 0 && !isCreating.value) {
    toast.success(selected.length === 1 ? 'Файл загружен' : `Загружено файлов: ${selected.length}`)
  }
  return latest
}

async function addCovers(selected: File[]) {
  const images = selected.filter((f) => !f.type || f.type.startsWith('image/'))
  if (images.length === 0) return

  if (isCreating.value) {
    for (const file of images) {
      queueSeq += 1
      queuedCovers.value.push({
        id: `qc-${queueSeq}`,
        file,
        previewUrl: URL.createObjectURL(file),
      })
    }
    return
  }

  if (print.value) {
    await uploadCoversToPrint(print.value, images)
  }
}

async function addBuildFiles(selected: File[]) {
  if (selected.length === 0) return

  if (isCreating.value) {
    for (const file of selected) {
      queueSeq += 1
      queuedFiles.value.push({
        id: `qf-${queueSeq}`,
        file,
        ext: extractExt(file.name),
      })
    }
    return
  }

  if (print.value) {
    await uploadFilesToPrint(print.value, selected)
  }
}

function handleCoverInputChange(event: Event) {
  const input = event.target as HTMLInputElement
  const selected = Array.from(input.files ?? [])
  input.value = ''
  void addCovers(selected)
}

function handleBuildFileInputChange(event: Event) {
  const input = event.target as HTMLInputElement
  const selected = Array.from(input.files ?? [])
  input.value = ''
  void addBuildFiles(selected)
}

function handleCoverDrop(event: DragEvent) {
  isDraggingCover.value = false
  const selected = Array.from(event.dataTransfer?.files ?? [])
  void addCovers(selected)
}

function handleBuildFileDrop(event: DragEvent) {
  isDraggingFile.value = false
  const selected = Array.from(event.dataTransfer?.files ?? [])
  void addBuildFiles(selected)
}

function shiftQueuedCover(idx: number, delta: -1 | 1) {
  const next = idx + delta
  if (next < 0 || next >= queuedCovers.value.length) return
  const list = [...queuedCovers.value]
  const a = list[idx]
  const b = list[next]
  if (!a || !b) return
  list[idx] = b
  list[next] = a
  queuedCovers.value = list
}

function removeQueuedCover(idx: number) {
  const entry = queuedCovers.value[idx]
  if (entry) URL.revokeObjectURL(entry.previewUrl)
  queuedCovers.value.splice(idx, 1)
}

function shiftQueuedFile(idx: number, delta: -1 | 1) {
  const next = idx + delta
  if (next < 0 || next >= queuedFiles.value.length) return
  const list = [...queuedFiles.value]
  const a = list[idx]
  const b = list[next]
  if (!a || !b) return
  list[idx] = b
  list[next] = a
  queuedFiles.value = list
}

function removeQueuedFile(idx: number) {
  queuedFiles.value.splice(idx, 1)
}

async function applyCoverOrder(nextOrder: string[]) {
  const current = print.value
  if (!current || isReorderingCovers.value) return
  isReorderingCovers.value = true
  try {
    const nextCovers = await mutations.reorderCovers.mutateAsync({
      printId: current.id,
      coverIds: nextOrder,
    })
    printEditor.syncPrint({ ...current, covers: nextCovers })
  } catch (error) {
    toast.error(await parseApiError(error, 'Не удалось изменить порядок обложек'))
  } finally {
    isReorderingCovers.value = false
  }
}

async function makeCoverMain(cover: PrintCoverDto) {
  const rest = covers.value.filter((c) => c.id !== cover.id).map((c) => c.id)
  await applyCoverOrder([cover.id, ...rest])
  toast.success('Главная обложка обновлена')
}

async function shiftCover(idx: number, delta: -1 | 1) {
  const targetIdx = idx + delta
  if (targetIdx < 0 || targetIdx >= covers.value.length) return
  const ids = covers.value.map((c) => c.id)
  const a = ids[idx]
  const b = ids[targetIdx]
  if (!a || !b) return
  ids[idx] = b
  ids[targetIdx] = a
  await applyCoverOrder(ids)
}

function requestDeleteCover(cover: PrintCoverDto) {
  const current = print.value
  if (!current) return
  confirmDialog.openConfirm({
    title: 'Удалить обложку?',
    description: 'Изображение будет удалено из хранилища без возможности восстановления.',
    confirmLabel: 'Удалить',
    destructive: true,
    onConfirm: async () => {
      deletingCoverId.value = cover.id
      try {
        await mutations.deleteCover.mutateAsync({ printId: current.id, coverId: cover.id })
        if (print.value?.id === current.id) {
          printEditor.syncPrint({
            ...print.value,
            covers: print.value.covers.filter((c) => c.id !== cover.id),
          })
        }
        toast.success('Обложка удалена')
      } catch (error) {
        toast.error(await parseApiError(error, 'Не удалось удалить обложку'))
      } finally {
        deletingCoverId.value = null
      }
    },
  })
}

function requestDeleteFile(file: PrintFileDto) {
  const current = print.value
  if (!current) return
  confirmDialog.openConfirm({
    title: 'Удалить файл?',
    description: `Файл «${file.fileName}» будет удалён из хранилища.`,
    confirmLabel: 'Удалить',
    destructive: true,
    onConfirm: async () => {
      deletingFileId.value = file.id
      try {
        await mutations.deleteFile.mutateAsync({ printId: current.id, fileId: file.id })
        if (print.value?.id === current.id) {
          printEditor.syncPrint({
            ...print.value,
            files: print.value.files.filter((f) => f.id !== file.id),
          })
        }
        toast.success('Файл удалён')
      } catch (error) {
        toast.error(await parseApiError(error, 'Не удалось удалить файл'))
      } finally {
        deletingFileId.value = null
      }
    },
  })
}

async function onSubmitForm() {
  const trimmedTitle = title.value.trim()
  if (!trimmedTitle || isSubmittingMeta.value) return

  formError.value = ''
  isSubmittingMeta.value = true

  const payload = {
    title: trimmedTitle,
    description: description.value.trim() || null,
    sourceUrl: sourceUrl.value.trim() || null,
    folderId: resolvedFolderId.value,
  }

  try {
    if (isCreating.value) {
      let created = await mutations.createPrint.mutateAsync(payload)
      const coversToUpload = queuedCovers.value.map((c) => c.file)
      const filesToUpload = queuedFiles.value.map((f) => f.file)

      if (coversToUpload.length > 0) {
        created = await uploadCoversToPrint(created, coversToUpload)
      }
      if (filesToUpload.length > 0) {
        created = await uploadFilesToPrint(created, filesToUpload)
      }

      revokeQueuedCovers()
      queuedFiles.value = []
      printEditor.syncPrint(created, 'created')
      toast.success('Принт добавлен')
      printEditor.close()
    } else if (print.value) {
      const updated = await mutations.updatePrint.mutateAsync({
        id: print.value.id,
        ...payload,
      })
      printEditor.syncPrint(updated, 'updated')
      toast.success('Изменения сохранены')
    }
  } catch (error) {
    formError.value = await parseApiError(error, 'Не удалось сохранить карточку')
  } finally {
    isSubmittingMeta.value = false
  }
}

function requestDeletePrint() {
  const current = print.value
  if (!current) return
  confirmDialog.openConfirm({
    title: `Удалить «${current.title}»?`,
    description: 'Карточка, все её обложки и билд-файлы будут удалены безвозвратно.',
    confirmLabel: 'Удалить',
    destructive: true,
    onConfirm: async () => {
      try {
        await mutations.deletePrint.mutateAsync(current.id)
        printEditor.notifyDeleted(current.id)
        toast.success('Принт удалён')
      } catch (error) {
        toast.error(await parseApiError(error, 'Не удалось удалить карточку'))
      }
    },
  })
}
</script>

<template>
  <Sheet v-if="user.isRealAdmin" :open="isOpen" @update:open="handleOpenChange">
    <SheetContent side="right" class="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
      <div data-testid="print-edit-sheet" class="flex min-h-0 flex-1 flex-col">
        <SheetHeader class="border-border shrink-0 border-b p-5 pr-12 text-left">
          <SheetTitle class="line-clamp-2 text-base leading-snug">
            {{ isCreating ? 'Новый 3D-принт' : (print?.title ?? 'Редактировать принт') }}
          </SheetTitle>
          <SheetDescription class="flex flex-wrap items-center gap-2 text-xs">
            <span>
              {{
                isCreating
                  ? 'Заполни карточку и сразу закинь обложки 4:3 и билд-файлы.'
                  : 'Параметры карточки, галерея обложек и файлы для скачивания.'
              }}
            </span>
            <a
              v-if="!isCreating && toSafeHttpUrl(print?.sourceUrl)"
              :href="toSafeHttpUrl(print?.sourceUrl) ?? undefined"
              target="_blank"
              rel="noopener noreferrer"
              class="border-border text-muted-foreground hover:text-foreground inline-flex h-6 items-center gap-1 rounded border px-2 text-xs transition-colors hover:bg-white/[0.06]"
            >
              <ExternalLink class="size-3" aria-hidden="true" />
              <span>Источник</span>
            </a>
          </SheetDescription>
        </SheetHeader>

        <form
          id="print-edit-form"
          class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5"
          @submit.prevent="onSubmitForm"
        >
          <section class="flex flex-col gap-3.5">
            <div class="flex flex-col gap-1.5">
              <Label for="print-sheet-title">Название</Label>
              <Input
                id="print-sheet-title"
                v-model="title"
                placeholder="Например: Моталка для пряжи (150%)"
                maxlength="200"
                required
              />
            </div>

            <div class="flex flex-col gap-1.5">
              <div class="flex items-center justify-between gap-2">
                <Label for="print-sheet-folder">Папка</Label>
                <button
                  type="button"
                  class="text-muted-foreground hover:text-foreground inline-flex cursor-pointer items-center gap-1 text-xs transition-colors"
                  @click="printEditor.openCreateFolder(resolvedFolderId)"
                >
                  <FolderPlus class="size-3.5" aria-hidden="true" />
                  <span>Новая папка</span>
                </button>
              </div>
              <Select :model-value="folderValue" @update:model-value="handleFolderChange">
                <SelectTrigger id="print-sheet-folder">
                  <SelectValue placeholder="Выбери папку" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem :value="ROOT_VALUE">Без папки</SelectItem>
                  <SelectItem v-for="opt in folderOptions" :key="opt.id" :value="opt.id">
                    {{ `${'— '.repeat(opt.depth)}${opt.label}` }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div class="flex flex-col gap-1.5">
              <Label for="print-sheet-source">Ссылка на источник (опционально)</Label>
              <Input
                id="print-sheet-source"
                v-model="sourceUrl"
                type="url"
                placeholder="https://makerworld.com/en/models/..."
                maxlength="2048"
              />
            </div>

            <div class="flex flex-col gap-1.5">
              <Label for="print-sheet-description">Заметка по печати (опционально)</Label>
              <textarea
                id="print-sheet-description"
                v-model="description"
                rows="4"
                maxlength="5000"
                placeholder="Пластик, сопло, стенки, заполнение, время печати или особенности сборки…"
                class="border-input placeholder:text-muted-foreground focus-visible:ring-ring flex w-full rounded-md border bg-transparent px-3 py-2 text-sm shadow-sm transition-colors focus-visible:ring-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
              />
            </div>

            <p
              v-if="formError"
              class="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-400"
              role="alert"
            >
              {{ formError }}
            </p>

            <div v-if="!isCreating" class="flex justify-end">
              <Button
                type="submit"
                size="sm"
                variant="secondary"
                :disabled="!metaChanged || !title.trim() || isSubmittingMeta"
              >
                <Loader2 v-if="isSubmittingMeta" class="mr-1.5 size-3.5 animate-spin" />
                <span>Сохранить описание</span>
              </Button>
            </div>
          </section>

          <Separator />

          <section class="flex flex-col gap-3">
            <div class="flex items-center justify-between gap-2">
              <Label class="text-muted-foreground text-xs tracking-wider uppercase">
                Обложки 4:3
                <span v-if="!isCreating && covers.length > 0" class="ml-1 tabular-nums">
                  ({{ covers.length }})
                </span>
                <span v-else-if="isCreating && queuedCovers.length > 0" class="ml-1 tabular-nums">
                  ({{ queuedCovers.length }})
                </span>
              </Label>
              <span
                v-if="coverProgressText"
                class="text-muted-foreground flex items-center gap-1.5 text-xs"
              >
                <Loader2 class="size-3.5 animate-spin" aria-hidden="true" />
                {{ coverProgressText }}
              </span>
            </div>

            <input
              ref="coverInput"
              type="file"
              :accept="ACCEPTED_COVERS"
              multiple
              class="hidden"
              @change="handleCoverInputChange"
            />

            <button
              type="button"
              :disabled="isBusy"
              class="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-4 py-3.5 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-50"
              :class="
                isDraggingCover
                  ? 'border-white/40 bg-white/[0.08]'
                  : 'border-white/15 bg-white/[0.02] hover:border-white/25 hover:bg-white/[0.04]'
              "
              @click="coverInput?.click()"
              @dragover.prevent="isDraggingCover = true"
              @dragleave="isDraggingCover = false"
              @drop.prevent="handleCoverDrop"
            >
              <span class="text-foreground inline-flex items-center gap-1.5 text-xs font-medium">
                <ImagePlus class="size-4" aria-hidden="true" />
                <span>Перетащи фото сюда или выбери файлы</span>
              </span>
              <span class="text-muted-foreground text-xs">
                Формат 4:3 · конвертируется в WebP до 1200×900
              </span>
            </button>

            <div v-if="isCreating && queuedCovers.length > 0" class="grid grid-cols-2 gap-2.5">
              <div
                v-for="(entry, idx) in queuedCovers"
                :key="entry.id"
                class="relative overflow-hidden rounded-lg border border-white/10 bg-black/50"
              >
                <div class="aspect-[4/3] w-full">
                  <img :src="entry.previewUrl" alt="" class="size-full object-cover" />
                </div>
                <span
                  v-if="idx === 0"
                  class="absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded bg-black/75 px-1.5 py-0.5 text-xs font-medium text-white backdrop-blur-sm"
                >
                  <Star class="size-3 fill-current" aria-hidden="true" />
                  Главная
                </span>
                <div
                  class="flex items-center justify-between gap-1 border-t border-white/10 bg-black/60 px-1.5 py-1"
                >
                  <div class="flex items-center gap-0.5">
                    <button
                      type="button"
                      aria-label="Сдвинуть обложку левее"
                      :disabled="idx === 0"
                      class="text-muted-foreground hover:text-foreground inline-flex size-6 cursor-pointer items-center justify-center rounded disabled:opacity-30"
                      @click="shiftQueuedCover(idx, -1)"
                    >
                      <ArrowLeft class="size-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Сдвинуть обложку правее"
                      :disabled="idx === queuedCovers.length - 1"
                      class="text-muted-foreground hover:text-foreground inline-flex size-6 cursor-pointer items-center justify-center rounded disabled:opacity-30"
                      @click="shiftQueuedCover(idx, 1)"
                    >
                      <ArrowRight class="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <button
                    type="button"
                    aria-label="Убрать обложку из очереди"
                    class="text-muted-foreground inline-flex size-6 cursor-pointer items-center justify-center rounded hover:bg-red-500/10 hover:text-red-400"
                    @click="removeQueuedCover(idx)"
                  >
                    <X class="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            <div v-else-if="!isCreating && covers.length > 0" class="grid grid-cols-2 gap-2.5">
              <div
                v-for="(cover, idx) in covers"
                :key="cover.id"
                class="relative overflow-hidden rounded-lg border border-white/10 bg-black/50"
              >
                <div class="aspect-[4/3] w-full">
                  <img :src="cover.url" alt="" class="size-full object-cover" />
                </div>
                <span
                  v-if="idx === 0"
                  class="absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded bg-black/75 px-1.5 py-0.5 text-xs font-medium text-white backdrop-blur-sm"
                >
                  <Star class="size-3 fill-current" aria-hidden="true" />
                  Главная
                </span>
                <div
                  class="flex items-center justify-between gap-1 border-t border-white/10 bg-black/60 px-1.5 py-1"
                >
                  <div class="flex items-center gap-0.5">
                    <button
                      v-if="idx > 0"
                      type="button"
                      title="Сделать главной"
                      aria-label="Сделать обложку главной"
                      :disabled="isReorderingCovers"
                      class="text-muted-foreground hover:text-foreground inline-flex size-6 cursor-pointer items-center justify-center rounded hover:bg-white/[0.08] disabled:opacity-30"
                      @click="makeCoverMain(cover)"
                    >
                      <Star class="size-3.5" aria-hidden="true" />
                    </button>
                    <button
                      v-if="covers.length > 1"
                      type="button"
                      title="Сдвинуть левее"
                      aria-label="Сдвинуть обложку левее"
                      :disabled="isReorderingCovers || idx === 0"
                      class="text-muted-foreground hover:text-foreground inline-flex size-6 cursor-pointer items-center justify-center rounded hover:bg-white/[0.08] disabled:opacity-30"
                      @click="shiftCover(idx, -1)"
                    >
                      <ArrowLeft class="size-3.5" aria-hidden="true" />
                    </button>
                    <button
                      v-if="covers.length > 1"
                      type="button"
                      title="Сдвинуть правее"
                      aria-label="Сдвинуть обложку правее"
                      :disabled="isReorderingCovers || idx === covers.length - 1"
                      class="text-muted-foreground hover:text-foreground inline-flex size-6 cursor-pointer items-center justify-center rounded hover:bg-white/[0.08] disabled:opacity-30"
                      @click="shiftCover(idx, 1)"
                    >
                      <ArrowRight class="size-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  <button
                    type="button"
                    title="Удалить обложку"
                    aria-label="Удалить обложку"
                    :disabled="deletingCoverId === cover.id"
                    class="text-muted-foreground inline-flex size-6 cursor-pointer items-center justify-center rounded hover:bg-red-500/10 hover:text-red-400"
                    @click="requestDeleteCover(cover)"
                  >
                    <Loader2
                      v-if="deletingCoverId === cover.id"
                      class="size-3.5 animate-spin"
                      aria-hidden="true"
                    />
                    <Trash2 v-else class="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </section>

          <Separator />

          <section class="flex flex-col gap-3">
            <div class="flex items-center justify-between gap-2">
              <Label class="text-muted-foreground text-xs tracking-wider uppercase">
                Билд-файлы
                <span v-if="!isCreating && files.length > 0" class="ml-1 tabular-nums">
                  ({{ files.length }})
                </span>
                <span v-else-if="isCreating && queuedFiles.length > 0" class="ml-1 tabular-nums">
                  ({{ queuedFiles.length }})
                </span>
              </Label>
              <span
                v-if="fileProgressText"
                class="text-muted-foreground flex items-center gap-1.5 text-xs"
              >
                <Loader2 class="size-3.5 animate-spin" aria-hidden="true" />
                {{ fileProgressText }}
              </span>
            </div>

            <input
              ref="buildFileInput"
              type="file"
              :accept="ACCEPTED_BUILD_FILES"
              multiple
              class="hidden"
              @change="handleBuildFileInputChange"
            />

            <button
              type="button"
              :disabled="isBusy"
              class="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-4 py-3.5 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-50"
              :class="
                isDraggingFile
                  ? 'border-white/40 bg-white/[0.08]'
                  : 'border-white/15 bg-white/[0.02] hover:border-white/25 hover:bg-white/[0.04]'
              "
              @click="buildFileInput?.click()"
              @dragover.prevent="isDraggingFile = true"
              @dragleave="isDraggingFile = false"
              @drop.prevent="handleBuildFileDrop"
            >
              <span class="text-foreground inline-flex items-center gap-1.5 text-xs font-medium">
                <Upload class="size-4" aria-hidden="true" />
                <span>Перетащи билд-файлы сюда или выбери на диске</span>
              </span>
              <span class="text-muted-foreground text-xs">
                .3mf, .stl, .step, .stp, .obj, .gcode, .zip · до 50 МБ на файл
              </span>
            </button>

            <ul v-if="isCreating && queuedFiles.length > 0" class="flex flex-col gap-2">
              <li
                v-for="(entry, idx) in queuedFiles"
                :key="entry.id"
                class="border-border flex items-start justify-between gap-2.5 rounded-lg border bg-white/[0.025] p-3"
              >
                <div class="flex min-w-0 flex-1 flex-col gap-1">
                  <span class="line-clamp-2 text-sm leading-snug font-medium break-words">
                    {{ formatBuildFileLabel(entry.file.name, entry.ext) }}
                  </span>
                  <div class="flex items-center gap-2 text-xs">
                    <Badge variant="outline" class="px-1.5 py-0 font-mono text-xs uppercase">
                      .{{ entry.ext }}
                    </Badge>
                    <span class="text-muted-foreground tabular-nums">
                      {{ formatFileSize(entry.file.size) }}
                    </span>
                  </div>
                </div>

                <div class="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    aria-label="Поднять файл выше"
                    :disabled="idx === 0"
                    class="text-muted-foreground hover:text-foreground inline-flex size-7 cursor-pointer items-center justify-center rounded hover:bg-white/[0.08] disabled:opacity-30"
                    @click="shiftQueuedFile(idx, -1)"
                  >
                    <ArrowUp class="size-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Опустить файл ниже"
                    :disabled="idx === queuedFiles.length - 1"
                    class="text-muted-foreground hover:text-foreground inline-flex size-7 cursor-pointer items-center justify-center rounded hover:bg-white/[0.08] disabled:opacity-30"
                    @click="shiftQueuedFile(idx, 1)"
                  >
                    <ArrowDown class="size-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Убрать файл из очереди"
                    class="text-muted-foreground inline-flex size-7 cursor-pointer items-center justify-center rounded hover:bg-red-500/10 hover:text-red-400"
                    @click="removeQueuedFile(idx)"
                  >
                    <X class="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            </ul>

            <ul v-else-if="!isCreating && files.length > 0" class="flex flex-col gap-2">
              <li
                v-for="file in files"
                :key="file.id"
                class="border-border flex items-start justify-between gap-2.5 rounded-lg border bg-white/[0.025] p-3"
              >
                <div class="flex min-w-0 flex-1 flex-col gap-1">
                  <span class="line-clamp-2 text-sm leading-snug font-medium break-words">
                    {{ formatBuildFileLabel(file.fileName, file.ext) }}
                  </span>
                  <div class="flex items-center gap-2 text-xs">
                    <Badge variant="outline" class="px-1.5 py-0 font-mono text-xs uppercase">
                      .{{ file.ext }}
                    </Badge>
                    <span class="text-muted-foreground tabular-nums">
                      {{ formatFileSize(file.sizeBytes) }}
                    </span>
                  </div>
                </div>

                <div class="flex shrink-0 items-center gap-1">
                  <a
                    :href="file.downloadUrl"
                    :download="file.fileName"
                    :title="`Скачать ${file.fileName}`"
                    :aria-label="`Скачать ${file.fileName}`"
                    class="text-muted-foreground hover:text-foreground inline-flex size-8 items-center justify-center rounded-md transition-colors hover:bg-white/[0.08]"
                  >
                    <Download class="size-4" aria-hidden="true" />
                  </a>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    class="text-muted-foreground size-8 shrink-0 hover:bg-red-500/10 hover:text-red-400"
                    :title="`Удалить ${file.fileName}`"
                    :aria-label="`Удалить ${file.fileName}`"
                    :disabled="deletingFileId === file.id"
                    @click="requestDeleteFile(file)"
                  >
                    <Loader2
                      v-if="deletingFileId === file.id"
                      class="size-4 animate-spin"
                      aria-hidden="true"
                    />
                    <Trash2 v-else class="size-4" aria-hidden="true" />
                  </Button>
                </div>
              </li>
            </ul>
          </section>
        </form>

        <div class="border-border flex shrink-0 items-center justify-between gap-2 border-t p-4">
          <Button
            v-if="!isCreating"
            type="button"
            variant="ghost"
            size="sm"
            class="gap-1.5 text-red-400 hover:bg-red-500/10 hover:text-red-400"
            :disabled="isBusy"
            @click="requestDeletePrint"
          >
            <Trash2 class="size-4" aria-hidden="true" />
            <span>Удалить принт</span>
          </Button>
          <div v-else />

          <div class="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              :disabled="isSubmittingMeta"
              @click="printEditor.close()"
            >
              {{ isCreating ? 'Отмена' : 'Закрыть' }}
            </Button>
            <Button
              v-if="isCreating"
              type="submit"
              form="print-edit-form"
              size="sm"
              :disabled="isBusy || !title.trim()"
            >
              <Loader2 v-if="isBusy" class="mr-1.5 size-4 animate-spin" aria-hidden="true" />
              <span>Создать принт</span>
            </Button>
          </div>
        </div>
      </div>
    </SheetContent>
  </Sheet>
</template>

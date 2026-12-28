<script setup lang="ts">
import {
  Box,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileArchive,
  Layers,
  Pencil,
} from '@lucide/vue'
import { useEventListener } from '@vueuse/core'
import { computed, ref, watch } from 'vue'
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
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  formatBuildFileLabel,
  formatFileSize,
  formatSourceHost,
  getBuildFileFormatHint,
  getFolderBreadcrumbs,
} from '@/composables/print-tree'
import type { PrintCoverDto, PrintFolderDto, PrintItemDto } from '@/lib/api'

const SWIPE_THRESHOLD_PX = 40

const props = defineProps<{
  open: boolean
  item: PrintItemDto | null
  folders: PrintFolderDto[]
  isAdmin: boolean
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  edit: [item: PrintItemDto]
  navigateFolder: [folderId: string | undefined]
  prefetchFolder: [folderId: string | undefined]
}>()

const dialogFocusRef = ref<HTMLElement | null>(null)
const activeCoverIndex = ref(0)
let pointerStartX: number | null = null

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

function handleDialogKeydown(event: KeyboardEvent) {
  if (!props.open || !props.item || covers.value.length <= 1) return
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const target = event.target as HTMLElement | null
  const tag = target?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
    return
  }

  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    prevCover()
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    nextCover()
  }
}

useEventListener('keydown', handleDialogKeydown)

function handleStagePointerDown(event: PointerEvent) {
  if (covers.value.length <= 1) return
  pointerStartX = event.clientX
}

function handleStagePointerUp(event: PointerEvent) {
  if (pointerStartX === null || covers.value.length <= 1) return
  const delta = event.clientX - pointerStartX
  pointerStartX = null
  if (Math.abs(delta) < SWIPE_THRESHOLD_PX) return
  if (delta > 0) prevCover()
  else nextCover()
}

function handleOpenAutoFocus(event: Event) {
  event.preventDefault()
  dialogFocusRef.value?.focus()
}

function jumpToFolder(folderId: string | undefined) {
  emit('navigateFolder', folderId)
}
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent
      v-if="item"
      class="inset-0 flex h-dvh max-h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 focus:outline-none sm:inset-auto sm:top-[50%] sm:left-[50%] sm:h-auto sm:max-h-[90vh] sm:max-w-4xl sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-xl sm:border lg:max-w-5xl"
      @open-auto-focus="handleOpenAutoFocus"
    >
      <div
        ref="dialogFocusRef"
        tabindex="-1"
        class="flex min-h-0 flex-1 flex-col focus:outline-none"
      >
        <DialogHeader
          class="border-border shrink-0 gap-2 border-b px-5 py-4 pr-14 text-left sm:px-6"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <nav aria-label="Расположение принта" class="flex flex-wrap items-center gap-1 text-xs">
              <button
                type="button"
                class="text-muted-foreground hover:text-foreground inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 transition-colors hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:ring-white/30 focus-visible:outline-none"
                @mouseenter="emit('prefetchFolder', undefined)"
                @focusin="emit('prefetchFolder', undefined)"
                @click="jumpToFolder(undefined)"
              >
                <Layers class="size-3.5" aria-hidden="true" />
                <span>Все принты</span>
              </button>
              <template v-for="crumb in breadcrumbs" :key="crumb.id">
                <span class="text-muted-foreground/40" aria-hidden="true">/</span>
                <button
                  type="button"
                  class="text-muted-foreground hover:text-foreground cursor-pointer rounded px-1.5 py-0.5 transition-colors hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:ring-white/30 focus-visible:outline-none"
                  @mouseenter="emit('prefetchFolder', crumb.id)"
                  @focusin="emit('prefetchFolder', crumb.id)"
                  @click="jumpToFolder(crumb.id)"
                >
                  {{ crumb.name }}
                </button>
              </template>
            </nav>

            <Button
              v-if="isAdmin"
              type="button"
              variant="outline"
              size="sm"
              class="h-7 gap-1.5 px-2.5 text-xs"
              @click="emit('edit', item)"
            >
              <Pencil class="size-3.5" aria-hidden="true" />
              <span>Редактировать</span>
            </Button>
          </div>

          <DialogTitle class="text-xl leading-tight font-semibold tracking-tight sm:text-2xl">
            {{ item.title }}
          </DialogTitle>
          <DialogDescription class="sr-only">
            Галерея фотографий, заметки по печати и билд-файлы модели «{{ item.title }}».
          </DialogDescription>
        </DialogHeader>

        <div class="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">
          <div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div class="flex flex-col gap-3 lg:col-span-7">
              <div
                class="border-border relative aspect-[4/3] w-full touch-pan-y overflow-hidden rounded-xl border bg-zinc-950 select-none"
                @pointerdown="handleStagePointerDown"
                @pointerup="handleStagePointerUp"
              >
                <img
                  v-if="activeCover"
                  :src="activeCover.url"
                  :alt="item.title"
                  class="size-full object-contain"
                />
                <div
                  v-else
                  class="text-muted-foreground/50 flex size-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-zinc-800/70 to-zinc-950"
                >
                  <Box class="size-12 stroke-[1.5]" aria-hidden="true" />
                  <span class="text-sm">Фотографии пока не добавлены</span>
                </div>

                <template v-if="covers.length > 1">
                  <button
                    type="button"
                    aria-label="Предыдущее фото"
                    class="absolute top-1/2 left-2.5 inline-flex size-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/65 text-white/90 backdrop-blur-sm transition-colors hover:bg-black/85 focus-visible:ring-2 focus-visible:ring-white/40 focus-visible:outline-none sm:size-9"
                    @click="prevCover"
                  >
                    <ChevronLeft class="size-5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Следующее фото"
                    class="absolute top-1/2 right-2.5 inline-flex size-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/65 text-white/90 backdrop-blur-sm transition-colors hover:bg-black/85 focus-visible:ring-2 focus-visible:ring-white/40 focus-visible:outline-none sm:size-9"
                    @click="nextCover"
                  >
                    <ChevronRight class="size-5" aria-hidden="true" />
                  </button>

                  <span
                    class="pointer-events-none absolute top-2.5 right-2.5 rounded-md border border-white/15 bg-black/70 px-2 py-0.5 text-xs font-medium text-white/95 tabular-nums backdrop-blur-sm"
                  >
                    {{ activeCoverIndex + 1 }} / {{ covers.length }}
                  </span>
                </template>
              </div>

              <div v-if="covers.length > 1" class="flex gap-2 overflow-x-auto pb-1">
                <button
                  v-for="(cover, index) in covers"
                  :key="cover.id"
                  type="button"
                  :aria-label="`Фото ${index + 1} из ${covers.length}`"
                  :aria-pressed="index === activeCoverIndex"
                  class="relative aspect-[4/3] w-20 shrink-0 cursor-pointer overflow-hidden rounded-lg border transition-all focus-visible:ring-2 focus-visible:ring-white/40 focus-visible:outline-none"
                  :class="
                    index === activeCoverIndex
                      ? 'border-white/75 ring-2 ring-white/25'
                      : 'border-white/10 opacity-65 hover:opacity-100'
                  "
                  @click="activeCoverIndex = index"
                >
                  <img :src="cover.url" alt="" class="size-full object-cover" />
                </button>
              </div>
            </div>

            <div class="flex min-w-0 flex-col gap-5 lg:col-span-5">
              <template v-if="item.sourceUrl || item.description">
                <div class="flex flex-col gap-3">
                  <div v-if="item.sourceUrl" class="flex">
                    <a
                      :href="item.sourceUrl"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="border-border text-foreground inline-flex max-w-full items-center gap-2 rounded-lg border bg-white/[0.04] px-3 py-1.5 text-xs font-medium transition-colors hover:border-white/25 hover:bg-white/[0.08]"
                    >
                      <ExternalLink
                        class="text-muted-foreground size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span class="truncate">Источник: {{ formatSourceHost(item.sourceUrl) }}</span>
                    </a>
                  </div>

                  <div v-if="item.description" class="flex flex-col gap-1.5">
                    <h3
                      class="text-muted-foreground text-xs font-semibold tracking-wider uppercase"
                    >
                      Заметка
                    </h3>
                    <p class="text-foreground/90 text-sm leading-relaxed whitespace-pre-wrap">
                      {{ item.description }}
                    </p>
                  </div>
                </div>

                <Separator class="bg-white/[0.08]" />
              </template>

              <div class="flex flex-col gap-3">
                <div class="flex items-baseline justify-between gap-2">
                  <h3 class="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
                    Файлы для печати
                  </h3>
                  <span v-if="files.length > 0" class="text-muted-foreground text-xs tabular-nums">
                    {{ files.length }} · {{ formatFileSize(totalFilesSize) }}
                  </span>
                </div>

                <div
                  v-if="files.length === 0"
                  class="text-muted-foreground flex flex-col items-center gap-1.5 rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-4 py-6 text-center text-xs"
                >
                  <FileArchive class="size-6 opacity-60" aria-hidden="true" />
                  <span>Файлы для этой модели пока не добавлены</span>
                </div>

                <ul v-else class="flex flex-col gap-2.5">
                  <li
                    v-for="file in files"
                    :key="file.id"
                    class="flex items-start justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] p-3 transition-colors hover:border-white/[0.15]"
                  >
                    <div class="flex min-w-0 flex-1 flex-col gap-1.5">
                      <span
                        class="text-foreground line-clamp-2 text-sm leading-snug font-medium break-words"
                      >
                        {{ formatBuildFileLabel(file.fileName, file.ext) }}
                      </span>

                      <div class="flex flex-wrap items-center gap-2 text-xs">
                        <Tooltip :delay-duration="200">
                          <TooltipTrigger as-child>
                            <Badge
                              variant="secondary"
                              class="text-muted-foreground cursor-help border border-white/10 bg-white/[0.05] px-1.5 py-0 font-mono text-xs font-medium uppercase"
                            >
                              .{{ file.ext }}
                            </Badge>
                          </TooltipTrigger>
                          <TooltipContent side="top" class="max-w-64">
                            <p>{{ getBuildFileFormatHint(file.ext) }}</p>
                          </TooltipContent>
                        </Tooltip>

                        <span class="text-muted-foreground tabular-nums">
                          {{ formatFileSize(file.sizeBytes) }}
                        </span>
                      </div>
                    </div>

                    <a
                      :href="file.downloadUrl"
                      :download="file.fileName"
                      :title="`Скачать ${file.fileName}`"
                      :aria-label="`Скачать ${file.fileName}`"
                      class="text-foreground inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-3 text-xs font-medium transition-colors hover:border-white/25 hover:bg-white/[0.12] sm:h-9"
                    >
                      <Download class="size-3.5 shrink-0" aria-hidden="true" />
                      <span>Скачать</span>
                    </a>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      </div>
    </DialogContent>
  </Dialog>
</template>

<script setup lang="ts">
import { Box, ChevronDown, Download, Folder, Images, Pencil } from '@lucide/vue'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatBuildFileLabel, formatFileSize, summarizePrintFiles } from '@/composables/print-tree'
import { isImageReady } from '@/utils/image'
import { pluralRu } from '@/utils/plural-ru'
import type { PrintItemDto } from '@/lib/api'

const FILE_FORMS = ['файл', 'файла', 'файлов'] as const

const props = defineProps<{
  item: PrintItemDto
  folderName?: string | undefined
  isAdmin?: boolean
}>()

const emit = defineEmits<{
  open: [item: PrintItemDto]
  edit: [item: PrintItemDto]
}>()

const mainCover = computed(() => props.item.covers[0] ?? null)
const singleFile = computed(() =>
  props.item.files.length === 1 ? (props.item.files[0] ?? null) : null,
)
const hasMultipleFiles = computed(() => props.item.files.length > 1)
const fileSummary = computed(() => summarizePrintFiles(props.item.files))

const isFilesPopoverOpen = ref(false)
const coverImgRef = ref<HTMLImageElement | null>(null)
const isCoverLoaded = ref(false)
const skipCoverFade = ref(false)
const hasCoverError = ref(false)

function revealIfCached() {
  if (!isImageReady(coverImgRef.value)) return
  skipCoverFade.value = true
  isCoverLoaded.value = true
}

watch(
  () => mainCover.value?.url,
  async () => {
    isCoverLoaded.value = false
    skipCoverFade.value = false
    hasCoverError.value = false
    await nextTick()
    revealIfCached()
  },
)

onMounted(revealIfCached)

const fileBadgeLabel = computed(() => {
  if (fileSummary.value.count === 0) return 'Без файлов'
  const formatPart = fileSummary.value.exts.slice(0, 2).join('/')
  const countPart =
    fileSummary.value.count > 1
      ? ` · ${fileSummary.value.count} ${pluralRu(fileSummary.value.count, FILE_FORMS)}`
      : ''
  return `${formatPart}${countPart} · ${formatFileSize(fileSummary.value.totalBytes)}`
})

const overlayButtonClass =
  'bg-black/55 backdrop-blur-sm border-white/25 text-white hover:text-white hover:bg-black/80 hover:border-white/40'
</script>

<template>
  <article
    data-testid="print-card"
    class="group relative flex h-full flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.025] transition-colors duration-150 hover:border-white/[0.16] hover:bg-white/[0.04]"
  >
    <div class="relative aspect-[4/3] w-full shrink-0 overflow-hidden bg-zinc-900">
      <button
        type="button"
        class="absolute inset-0 z-10 cursor-pointer focus-visible:ring-2 focus-visible:ring-white/40 focus-visible:outline-none focus-visible:ring-inset"
        :aria-label="`Открыть «${item.title}»`"
        @click="emit('open', item)"
      />

      <img
        v-if="mainCover && !hasCoverError"
        ref="coverImgRef"
        :src="mainCover.url"
        :alt="item.title"
        loading="lazy"
        decoding="async"
        class="size-full object-cover"
        :class="[
          skipCoverFade ? '' : 'transition-opacity duration-200 ease-out',
          isCoverLoaded ? 'opacity-100' : 'opacity-0',
        ]"
        @load="isCoverLoaded = true"
        @error="hasCoverError = true"
      />
      <div
        v-else
        class="text-muted-foreground/50 flex size-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-zinc-800/80 to-zinc-900"
      >
        <Box class="size-9 stroke-[1.5]" aria-hidden="true" />
        <span class="text-xs">Нет обложки</span>
      </div>

      <Button
        v-if="isAdmin"
        type="button"
        variant="outline"
        size="icon"
        title="Редактировать принт"
        aria-label="Редактировать принт"
        class="absolute top-2 left-2 z-20 size-7 opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-visible:opacity-100 sm:size-8"
        :class="overlayButtonClass"
        @click.stop="emit('edit', item)"
      >
        <Pencil class="size-3.5 sm:size-4" aria-hidden="true" />
      </Button>

      <span
        v-if="item.covers.length > 1"
        class="pointer-events-none absolute top-2 right-2 z-10 inline-flex items-center gap-1 rounded-md border border-white/15 bg-black/65 px-2 py-0.5 text-xs font-medium text-white/95 tabular-nums backdrop-blur-sm"
      >
        <Images class="size-3" aria-hidden="true" />
        {{ item.covers.length }}
      </span>
    </div>

    <div class="flex min-w-0 flex-1 flex-col gap-2.5 p-3">
      <div class="flex min-w-0 flex-col gap-1">
        <Tooltip :delay-duration="300">
          <TooltipTrigger as-child>
            <h3
              class="text-foreground line-clamp-2 overflow-hidden text-[0.9375rem] leading-snug font-semibold tracking-[-0.01em]"
            >
              <button
                type="button"
                class="cursor-pointer text-left underline-offset-4 transition-colors hover:text-white hover:underline focus-visible:underline focus-visible:outline-none"
                @click="emit('open', item)"
              >
                {{ item.title }}
              </button>
            </h3>
          </TooltipTrigger>
          <TooltipContent side="top" class="max-w-[18.75rem]">
            <p>{{ item.title }}</p>
          </TooltipContent>
        </Tooltip>

        <div
          v-if="folderName"
          class="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs"
        >
          <Folder class="size-3 shrink-0" aria-hidden="true" />
          <span class="truncate">{{ folderName }}</span>
        </div>
      </div>

      <div
        class="mt-auto flex min-h-8 items-center justify-between gap-2 border-t border-white/[0.07] pt-2.5"
      >
        <div class="min-w-0 flex-1">
          <Badge
            variant="secondary"
            class="text-muted-foreground max-w-full truncate border border-white/10 bg-white/[0.04] px-2 py-0.5 text-xs font-normal"
          >
            {{ fileBadgeLabel }}
          </Badge>
        </div>

        <a
          v-if="singleFile"
          :href="singleFile.downloadUrl"
          :download="singleFile.fileName"
          :title="`Скачать ${singleFile.fileName}`"
          :aria-label="`Скачать ${singleFile.fileName}`"
          class="text-foreground inline-flex size-9 shrink-0 items-center justify-center rounded-md border border-white/15 bg-white/[0.06] transition-colors hover:border-white/25 hover:bg-white/[0.12] sm:size-8"
        >
          <Download class="size-4" aria-hidden="true" />
        </a>

        <Popover v-else-if="hasMultipleFiles" v-model:open="isFilesPopoverOpen">
          <PopoverTrigger as-child>
            <button
              type="button"
              :title="`Выбрать файл для скачивания (${item.files.length})`"
              :aria-label="`Выбрать файл для скачивания (${item.files.length})`"
              class="text-foreground inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-white/15 bg-white/[0.06] px-2 text-xs font-medium transition-colors hover:border-white/25 hover:bg-white/[0.12] sm:h-8"
            >
              <Download class="size-3.5" aria-hidden="true" />
              <span class="tabular-nums">{{ item.files.length }}</span>
              <ChevronDown class="text-muted-foreground size-3" aria-hidden="true" />
            </button>
          </PopoverTrigger>

          <PopoverContent align="end" :side-offset="6" class="w-80 p-2">
            <p class="text-muted-foreground px-2 pt-0.5 pb-1.5 text-xs font-medium">
              Файлы модели ({{ item.files.length }})
            </p>
            <ul class="flex flex-col gap-1">
              <li v-for="file in item.files" :key="file.id">
                <a
                  :href="file.downloadUrl"
                  :download="file.fileName"
                  :aria-label="`Скачать ${file.fileName}`"
                  class="flex items-start justify-between gap-2.5 rounded-md px-2 py-2 transition-colors hover:bg-white/[0.08]"
                  @click="isFilesPopoverOpen = false"
                >
                  <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span
                      class="text-foreground line-clamp-2 text-xs leading-snug font-medium break-words"
                    >
                      {{ formatBuildFileLabel(file.fileName, file.ext) }}
                    </span>
                    <span class="text-muted-foreground text-xs tabular-nums">
                      .{{ file.ext.toUpperCase() }} · {{ formatFileSize(file.sizeBytes) }}
                    </span>
                  </div>
                  <Download
                    class="text-muted-foreground mt-0.5 size-4 shrink-0"
                    aria-hidden="true"
                  />
                </a>
              </li>
            </ul>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  </article>
</template>

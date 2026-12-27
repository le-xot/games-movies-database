<script setup lang="ts">
import { Box, Download, Folder, Images } from '@lucide/vue'
import { computed } from 'vue'
import { Badge } from '@/components/ui/badge'
import { formatFileSize, summarizePrintFiles } from '@/pages/prints/composables/print-tree'
import { pluralRu } from '@/utils/plural-ru'
import type { PrintItemDto } from '@/lib/api'

const FILE_FORMS = ['файл', 'файла', 'файлов'] as const

const props = defineProps<{
  item: PrintItemDto
  folderName?: string | undefined
}>()

const emit = defineEmits<{
  open: [item: PrintItemDto]
}>()

const mainCover = computed(() => props.item.covers[0] ?? null)
const primaryFile = computed(() => props.item.files[0] ?? null)
const fileSummary = computed(() => summarizePrintFiles(props.item.files))

const fileBadgeLabel = computed(() => {
  if (fileSummary.value.count === 0) return 'Без файлов'
  const formatPart = fileSummary.value.exts.slice(0, 2).join('/')
  const countPart =
    fileSummary.value.count > 1
      ? ` · ${fileSummary.value.count} ${pluralRu(fileSummary.value.count, FILE_FORMS)}`
      : ''
  return `${formatPart}${countPart} · ${formatFileSize(fileSummary.value.totalBytes)}`
})
</script>

<template>
  <article
    class="border-border group relative flex flex-col overflow-hidden rounded-xl border bg-white/[0.025] transition-all hover:border-sky-500/40 hover:bg-white/[0.04]"
  >
    <button
      type="button"
      class="absolute inset-0 z-10 cursor-pointer rounded-xl focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:outline-none focus-visible:ring-inset"
      :aria-label="`Открыть карточку «${item.title}»`"
      @click="emit('open', item)"
    />
    <div class="relative aspect-[4/3] w-full overflow-hidden bg-black/50">
      <img
        v-if="mainCover"
        :src="mainCover.url"
        :alt="item.title"
        loading="lazy"
        decoding="async"
        class="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      />
      <div
        v-else
        class="text-muted-foreground/45 flex size-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-sky-950/35 via-black/40 to-cyan-950/25"
      >
        <Box class="size-10 stroke-[1.5]" aria-hidden="true" />
        <span class="text-xs">Нет обложки</span>
      </div>

      <span
        v-if="item.covers.length > 1"
        class="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-md bg-black/70 px-2 py-0.5 text-[0.6875rem] font-medium text-white/90 backdrop-blur-sm"
      >
        <Images class="size-3" aria-hidden="true" />
        {{ item.covers.length }}
      </span>
    </div>

    <div class="flex flex-1 flex-col gap-2.5 p-3.5">
      <div class="flex flex-col gap-1">
        <h3
          class="text-foreground line-clamp-2 text-sm leading-snug font-semibold tracking-tight transition-colors group-hover:text-sky-300"
        >
          {{ item.title }}
        </h3>

        <div v-if="folderName" class="text-muted-foreground inline-flex items-center gap-1 text-xs">
          <Folder class="size-3 shrink-0 text-sky-400/75" aria-hidden="true" />
          <span class="truncate">{{ folderName }}</span>
        </div>
      </div>

      <div class="mt-auto flex items-center justify-between gap-2 pt-1">
        <Badge
          variant="secondary"
          class="max-w-full truncate text-[0.6875rem] font-medium"
          :class="
            fileSummary.count > 0
              ? 'border border-sky-500/25 bg-sky-500/10 text-sky-200'
              : 'text-muted-foreground bg-white/[0.05]'
          "
        >
          {{ fileBadgeLabel }}
        </Badge>

        <a
          v-if="primaryFile"
          :href="primaryFile.downloadUrl"
          :download="primaryFile.fileName"
          :title="`Скачать ${primaryFile.fileName}`"
          :aria-label="`Скачать ${primaryFile.fileName}`"
          class="relative z-20 inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-sky-500/30 bg-sky-500/15 text-sky-300 transition-colors hover:bg-sky-500/25 hover:text-sky-100"
        >
          <Download class="size-4" aria-hidden="true" />
        </a>
      </div>
    </div>
  </article>
</template>

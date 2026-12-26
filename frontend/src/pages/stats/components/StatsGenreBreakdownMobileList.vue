<script setup lang="ts">
import { ChevronRight } from '@lucide/vue'
import { RecordGenre } from '@/lib/api'
import { GENRE_REGISTRY } from '@/lib/genre-registry'
import type { DisplayBreakdownRow } from '@/pages/stats/constants/stats-constants'

defineProps<{
  rows: DisplayBreakdownRow[]
  hoveredKey: string | null
  summaryColumnTitle: string
}>()

const emit = defineEmits<{
  'select-genre': [genre: RecordGenre]
  'select-segment': [payload: { genre: RecordGenre; key: string }]
}>()
</script>

<template>
  <div class="divide-border/60 flex flex-col divide-y md:hidden">
    <div v-for="row in rows" :key="row.genre" class="flex flex-col gap-2 py-3 first:pt-1">
      <div class="flex items-center justify-between gap-2">
        <button
          type="button"
          class="text-foreground inline-flex min-h-8 cursor-pointer items-center gap-2 text-sm font-medium active:opacity-75"
          @click="emit('select-genre', row.genre)"
        >
          <component
            :is="GENRE_REGISTRY[row.genre].icon"
            class="text-muted-foreground size-4 shrink-0"
          />
          <span>{{ row.label }}</span>
          <ChevronRight class="text-muted-foreground/70 size-3.5" />
        </button>

        <div class="flex items-baseline gap-2.5 font-mono text-xs tabular-nums">
          <span>
            <strong class="text-foreground font-medium">{{ row.total }}</strong>
            <span class="text-muted-foreground ml-1 text-[11px]">{{ row.totalShare }}</span>
          </span>
          <span class="text-muted-foreground/40">·</span>
          <span class="text-muted-foreground text-[11px]">
            {{ summaryColumnTitle }}
            <strong class="text-foreground ml-0.5 font-semibold">
              {{ row.summaryMetric }}
            </strong>
          </span>
        </div>
      </div>

      <div
        class="bg-secondary/50 flex h-7 gap-0.5 overflow-hidden rounded-md transition-[width] duration-200 ease-out"
        :style="{ width: row.barWidth }"
      >
        <button
          v-for="segment in row.segments"
          :key="segment.key"
          type="button"
          class="flex h-full cursor-pointer items-center justify-center overflow-hidden font-mono text-[11px] font-semibold whitespace-nowrap text-white/95 transition-opacity duration-150 active:brightness-115"
          :class="hoveredKey && hoveredKey !== segment.key ? 'opacity-25' : ''"
          :style="{
            width: `${segment.share * 100}%`,
            backgroundColor: segment.color,
          }"
          :aria-label="segment.ariaLabel"
          @click="emit('select-segment', { genre: row.genre, key: segment.key })"
        >
          {{ segment.text }}
        </button>
      </div>
    </div>
  </div>
</template>

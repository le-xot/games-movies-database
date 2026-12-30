<script setup lang="ts">
import { RecordGenre } from '@/lib/api'
import { GENRE_REGISTRY } from '@/lib/genre-registry'
import type {
  DisplayBreakdownRow,
  DisplayBreakdownSegment,
} from '@/pages/stats/constants/stats-constants'

defineProps<{
  rows: DisplayBreakdownRow[]
  hoveredKey: string | null
  countColumnTitle: string
  barColumnTitle: string
  summaryColumnTitle: string
}>()

const emit = defineEmits<{
  'select-genre': [genre: RecordGenre]
  'select-segment': [payload: { genre: RecordGenre; key: string }]
  'segment-enter': [payload: { row: DisplayBreakdownRow; segment: DisplayBreakdownSegment }]
  'segment-leave': []
}>()
</script>

<template>
  <table class="hidden w-full border-collapse md:table">
    <thead>
      <tr class="border-border text-muted-foreground border-b text-xs font-medium">
        <th class="w-36 py-2 pr-3 text-left font-medium">Жанр</th>
        <th class="w-28 py-2 pr-4 text-right font-medium">{{ countColumnTitle }}</th>
        <th class="py-2 pr-4 text-left font-medium">{{ barColumnTitle }}</th>
        <th class="w-16 py-2 text-right font-medium">{{ summaryColumnTitle }}</th>
      </tr>
    </thead>
    <tbody>
      <tr
        v-for="row in rows"
        :key="row.genre"
        class="border-border/60 hover:bg-secondary/25 border-b transition-colors duration-150 last:border-b-0"
      >
        <td class="py-2.5 pr-3">
          <button
            type="button"
            class="text-foreground hover:text-primary focus-visible:ring-ring inline-flex min-h-6 cursor-pointer items-center gap-2 rounded-sm text-[13px] font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
            @click="emit('select-genre', row.genre)"
          >
            <component
              :is="GENRE_REGISTRY[row.genre].icon"
              class="text-muted-foreground size-3.5 shrink-0"
            />
            <span>{{ row.label }}</span>
          </button>
        </td>

        <td class="py-2.5 pr-4 text-right font-mono text-[13px] whitespace-nowrap tabular-nums">
          <span class="inline-grid grid-cols-[2.5rem_2.25rem] items-baseline gap-2 text-right">
            <span class="text-foreground font-medium">{{ row.total }}</span>
            <span class="text-muted-foreground text-[11px]">{{ row.totalShare }}</span>
          </span>
        </td>

        <td class="py-2.5 pr-4">
          <div class="flex w-full items-center">
            <div
              class="bg-secondary/50 flex h-6 gap-0.5 overflow-hidden rounded-[5px] transition-[width] duration-200 ease-out"
              :style="{ width: row.barWidth }"
            >
              <button
                v-for="segment in row.segments"
                :key="segment.key"
                type="button"
                class="focus-visible:ring-ring flex h-full cursor-pointer items-center justify-center overflow-hidden font-mono text-[11px] font-semibold whitespace-nowrap text-white/95 tabular-nums transition-[opacity,filter] duration-150 focus-visible:z-10 focus-visible:ring-2 focus-visible:outline-none"
                :class="
                  hoveredKey && hoveredKey !== segment.key ? 'opacity-25' : 'hover:brightness-115'
                "
                :style="{
                  width: `${segment.share * 100}%`,
                  backgroundColor: segment.color,
                }"
                :aria-label="segment.ariaLabel"
                :title="segment.ariaLabel"
                @mouseenter="emit('segment-enter', { row, segment })"
                @mouseleave="emit('segment-leave')"
                @focus="emit('segment-enter', { row, segment })"
                @blur="emit('segment-leave')"
                @click="emit('select-segment', { genre: row.genre, key: segment.key })"
              >
                {{ segment.text }}
              </button>
            </div>
          </div>
        </td>

        <td
          class="text-foreground py-2.5 text-right font-mono text-[13px] font-semibold whitespace-nowrap tabular-nums"
        >
          {{ row.summaryMetric }}
        </td>
      </tr>
    </tbody>
  </table>
</template>

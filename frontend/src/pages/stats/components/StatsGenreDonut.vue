<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  GENRE_COLORS,
  GENRE_LABELS,
  GENRE_ORDER,
  toPercent,
} from '@/pages/stats/constants/stats-constants'
import { pluralRu } from '@/utils/plural-ru'
import type { GenreCountDTO, RecordGenre } from '@/lib/api'

type GenreItem = GenreCountDTO & { label: string; color: string }

interface DonutSlice extends GenreItem {
  path: string | null
}

const SIZE = 240
const CX = SIZE / 2
const CY = SIZE / 2
const OUTER_R = 110
const INNER_R = 64
const MID_R = (OUTER_R + INNER_R) / 2
const STROKE_WIDTH = OUTER_R - INNER_R
const PAD_ANGLE = 0.02
const TAU = Math.PI * 2

const props = defineProps<{
  data: GenreCountDTO[]
  unit: readonly [string, string, string]
}>()

const hoveredGenre = ref<RecordGenre | null>(null)

const items = computed<GenreItem[]>(() =>
  props.data
    .map((item) => ({
      ...item,
      label: GENRE_LABELS[item.genre],
      color: GENRE_COLORS[item.genre],
    }))
    .sort((a, b) => GENRE_ORDER.indexOf(a.genre) - GENRE_ORDER.indexOf(b.genre)),
)

const total = computed(() => items.value.reduce((sum, item) => sum + item.count, 0))

const activeItem = computed(() =>
  hoveredGenre.value
    ? (items.value.find((item) => item.genre === hoveredGenre.value) ?? null)
    : null,
)

function polar(radius: number, angle: number): [number, number] {
  return [CX + radius * Math.cos(angle), CY + radius * Math.sin(angle)]
}

function describeDonutArc(startAngle: number, endAngle: number): string {
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0
  const [ox0, oy0] = polar(OUTER_R, startAngle)
  const [ox1, oy1] = polar(OUTER_R, endAngle)
  const [ix1, iy1] = polar(INNER_R, endAngle)
  const [ix0, iy0] = polar(INNER_R, startAngle)

  return [
    `M ${ox0.toFixed(2)} ${oy0.toFixed(2)}`,
    `A ${OUTER_R} ${OUTER_R} 0 ${largeArc} 1 ${ox1.toFixed(2)} ${oy1.toFixed(2)}`,
    `L ${ix1.toFixed(2)} ${iy1.toFixed(2)}`,
    `A ${INNER_R} ${INNER_R} 0 ${largeArc} 0 ${ix0.toFixed(2)} ${iy0.toFixed(2)}`,
    'Z',
  ].join(' ')
}

const slices = computed<DonutSlice[]>(() => {
  const positive = items.value.filter((item) => item.count > 0)
  if (positive.length === 0 || total.value <= 0) return []

  if (positive.length === 1) {
    return [{ ...positive[0]!, path: null }]
  }

  let cursor = -Math.PI / 2
  return positive.map((item) => {
    const sweep = (item.count / total.value) * TAU
    const pad = Math.min(PAD_ANGLE, sweep * 0.4)
    const startAngle = cursor + pad / 2
    const endAngle = cursor + sweep - pad / 2
    cursor += sweep

    return {
      ...item,
      path: describeDonutArc(startAngle, endAngle),
    }
  })
})
</script>

<template>
  <div class="flex flex-col gap-4">
    <template v-if="items.length">
      <div class="relative mx-auto size-[240px]">
        <svg
          :viewBox="`0 0 ${SIZE} ${SIZE}`"
          class="size-full"
          role="img"
          aria-label="Распределение по жанрам"
          @mouseleave="hoveredGenre = null"
        >
          <template v-for="slice in slices" :key="slice.genre">
            <path
              v-if="slice.path"
              :d="slice.path"
              :fill="slice.color"
              class="cursor-pointer transition-opacity duration-150"
              :class="hoveredGenre && hoveredGenre !== slice.genre ? 'opacity-40' : 'opacity-100'"
              @mouseenter="hoveredGenre = slice.genre"
            >
              <title>
                {{ slice.label }}: {{ slice.count }} ({{ toPercent(slice.count, total) }})
              </title>
            </path>
            <circle
              v-else
              :cx="CX"
              :cy="CY"
              :r="MID_R"
              fill="none"
              :stroke="slice.color"
              :stroke-width="STROKE_WIDTH"
              class="cursor-pointer"
              @mouseenter="hoveredGenre = slice.genre"
            >
              <title>{{ slice.label }}: {{ slice.count }} (100.0%)</title>
            </circle>
          </template>
        </svg>

        <div
          class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-16 text-center"
        >
          <template v-if="activeItem">
            <span class="text-2xl font-semibold tabular-nums">{{ activeItem.count }}</span>
            <span class="max-w-full truncate text-xs text-muted-foreground">
              {{ activeItem.label }}
            </span>
            <span class="text-[0.6875rem] tabular-nums text-muted-foreground/80">
              {{ toPercent(activeItem.count, total) }}
            </span>
          </template>
          <template v-else>
            <span class="text-2xl font-semibold tabular-nums">{{ total }}</span>
            <span class="text-xs text-muted-foreground">{{ pluralRu(total, unit) }}</span>
          </template>
        </div>
      </div>

      <ul class="flex flex-wrap gap-2">
        <li
          v-for="item in items"
          :key="item.genre"
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/10 bg-black/20 px-2.5 py-1 text-xs transition-opacity duration-150"
          :class="hoveredGenre && hoveredGenre !== item.genre ? 'opacity-50' : 'opacity-100'"
          @mouseenter="hoveredGenre = item.genre"
          @mouseleave="hoveredGenre = null"
        >
          <span class="size-2.5 shrink-0 rounded-full" :style="{ backgroundColor: item.color }" />
          <span>{{ item.label }}</span>
          <span class="tabular-nums text-muted-foreground">
            {{ item.count }} ({{ toPercent(item.count, total) }})
          </span>
        </li>
      </ul>
    </template>

    <p v-else class="py-8 text-center text-sm text-muted-foreground">Нет данных</p>
  </div>
</template>

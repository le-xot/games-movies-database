<script setup lang="ts">
import { ChevronRight } from '@lucide/vue'
import { computed, ref } from 'vue'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { RecordGenre, RecordGrade, RecordStatus } from '@/lib/api'
import { GENRE_REGISTRY } from '@/lib/genre-registry'
import {
  toPercent,
  toWholePercent,
  type BreakdownCategory,
  type GenreBreakdownRow,
} from '@/pages/stats/constants/stats-constants'

export type BreakdownMode = 'friends' | 'grade' | 'status'
export type BreakdownScale = 'abs' | 'pct'

const props = defineProps<{
  rows: GenreBreakdownRow[]
  categories: BreakdownCategory[]
  mode: BreakdownMode
  hoveredKey: string | null
}>()

const emit = defineEmits<{
  'update:mode': [mode: BreakdownMode]
  'update:hoveredKey': [key: string | null]
  'select-genre': [genre: RecordGenre]
  'select-segment': [payload: { genre: RecordGenre; key: string }]
}>()

interface RowSegment {
  key: string
  label: string
  emoji?: string
  color: string
  count: number
  share: number
}

interface HoveredCell {
  genreLabel: string
  categoryLabel: string
  emoji?: string
  count: number
  rowTotal: number
}

const scale = ref<BreakdownScale>('pct')
const hoveredCell = ref<HoveredCell | null>(null)

const rowTotal = (row: GenreBreakdownRow) => row.counts.reduce((sum, count) => sum + count, 0)

const grandTotal = computed(() => props.rows.reduce((sum, row) => sum + rowTotal(row), 0))
const maxRowTotal = computed(() => Math.max(...props.rows.map((row) => rowTotal(row)), 1))

const countColumnTitle = computed(() => {
  if (props.mode === 'friends') return 'Голосов'
  if (props.mode === 'status') return 'Записей'
  return 'Оценено'
})

const barColumnTitle = computed(() => {
  if (props.mode === 'status') return 'Статусы внутри жанра'
  if (props.mode === 'friends') return 'Оценки друзей внутри жанра'
  return 'Мои оценки внутри жанра'
})

const summaryColumnTitle = computed(() => (props.mode === 'status' ? 'Готово' : '🔥+👍'))

const hoveredCategory = computed(() =>
  props.hoveredKey
    ? (props.categories.find((category) => category.key === props.hoveredKey) ?? null)
    : null,
)

function segmentsFor(row: GenreBreakdownRow): RowSegment[] {
  const total = rowTotal(row)
  if (total === 0) return []
  return props.categories.flatMap((category, index) => {
    const count = row.counts[index] ?? 0
    if (count === 0) return []
    return [
      {
        key: category.key,
        label: category.label,
        emoji: category.emoji,
        color: category.color,
        count,
        share: count / total,
      },
    ]
  })
}

function barWidth(row: GenreBreakdownRow): string {
  if (scale.value === 'pct') return '100%'
  return `${Math.max((rowTotal(row) / maxRowTotal.value) * 100, 4).toFixed(1)}%`
}

function segmentText(row: GenreBreakdownRow, segment: RowSegment): string {
  const effectiveShare = scale.value === 'abs' ? segment.count / maxRowTotal.value : segment.share
  if (effectiveShare < 0.06) return ''
  return scale.value === 'abs'
    ? String(segment.count)
    : toWholePercent(segment.count, rowTotal(row))
}

function summaryMetric(row: GenreBreakdownRow): string {
  const total = rowTotal(row)
  if (total === 0) return '—'
  if (props.mode === 'status') {
    const doneIdx = props.categories.findIndex((cat) => cat.key === RecordStatus.DONE)
    const done = doneIdx >= 0 ? (row.counts[doneIdx] ?? 0) : 0
    return toWholePercent(done, total)
  }
  const recIdx = props.categories.findIndex((cat) => cat.key === RecordGrade.RECOMMEND)
  const likeIdx = props.categories.findIndex((cat) => cat.key === RecordGrade.LIKE)
  const positive =
    (recIdx >= 0 ? (row.counts[recIdx] ?? 0) : 0) + (likeIdx >= 0 ? (row.counts[likeIdx] ?? 0) : 0)
  return toWholePercent(positive, total)
}

function onSegmentEnter(row: GenreBreakdownRow, segment: RowSegment) {
  emit('update:hoveredKey', segment.key)
  hoveredCell.value = {
    genreLabel: row.label,
    categoryLabel: segment.label,
    emoji: segment.emoji,
    count: segment.count,
    rowTotal: rowTotal(row),
  }
}

function onSegmentLeave() {
  emit('update:hoveredKey', null)
  hoveredCell.value = null
}

function onLegendEnter(key: string) {
  emit('update:hoveredKey', key)
  hoveredCell.value = null
}

function onLegendLeave() {
  emit('update:hoveredKey', null)
}

function onLegendToggle(key: string) {
  hoveredCell.value = null
  emit('update:hoveredKey', props.hoveredKey === key ? null : key)
}

function onModeUpdate(value: string | number) {
  if (value === 'grade' || value === 'status' || value === 'friends') {
    emit('update:mode', value)
  }
}

function onScaleUpdate(value: string | number) {
  if (value === 'pct' || value === 'abs') {
    scale.value = value
  }
}
</script>

<template>
  <section class="flex flex-col gap-3 md:gap-3.5">
    <!-- Шапка: на мобилке масштаб в одной строке с заголовком, а вкладки на всю ширину ниже -->
    <div class="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-[15px] font-semibold tracking-tight text-foreground">По жанрам</h2>

        <Tabs :model-value="scale" class="md:hidden" @update:model-value="onScaleUpdate">
          <TabsList class="h-8">
            <TabsTrigger value="pct" class="px-2.5 text-xs">100%</TabsTrigger>
            <TabsTrigger value="abs" class="px-2.5 text-xs">Объём</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <div class="flex items-center gap-2">
        <Tabs :model-value="scale" class="hidden md:block" @update:model-value="onScaleUpdate">
          <TabsList class="h-8">
            <TabsTrigger value="pct" class="px-2.5 text-xs">Доли 100%</TabsTrigger>
            <TabsTrigger value="abs" class="px-2.5 text-xs">По объёму</TabsTrigger>
          </TabsList>
        </Tabs>

        <Tabs :model-value="mode" class="w-full md:w-auto" @update:model-value="onModeUpdate">
          <TabsList class="grid h-9 w-full grid-cols-3 md:inline-flex md:h-8 md:w-auto">
            <TabsTrigger value="grade" class="px-2.5 text-xs">Мои оценки</TabsTrigger>
            <TabsTrigger value="status" class="px-2.5 text-xs">Статусы</TabsTrigger>
            <TabsTrigger value="friends" class="px-2.5 text-xs">Друзья</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
    </div>

    <!-- Легенда: на мобилке ровная сетка 2×2 без десктопной фразы про hover -->
    <div
      v-if="rows.length"
      class="flex flex-col gap-2 rounded-lg border border-border bg-secondary/35 px-3 py-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-x-4 md:py-2"
    >
      <ul
        class="grid grid-cols-2 gap-x-3 gap-y-2 text-xs md:flex md:flex-wrap md:items-center md:gap-x-4 md:gap-y-1.5"
      >
        <li v-for="category in categories" :key="category.key">
          <button
            type="button"
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-sm text-left text-foreground transition-opacity duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            :class="hoveredKey && hoveredKey !== category.key ? 'opacity-30' : ''"
            @mouseenter="onLegendEnter(category.key)"
            @mouseleave="onLegendLeave"
            @focus="onLegendEnter(category.key)"
            @blur="onLegendLeave"
            @click="onLegendToggle(category.key)"
          >
            <span
              v-if="category.emoji"
              class="inline-flex h-[18px] w-5 shrink-0 items-center justify-center rounded text-[11px] leading-none"
              :style="{ backgroundColor: category.color }"
              aria-hidden="true"
            >
              {{ category.emoji }}
            </span>
            <span
              v-else
              class="size-2.5 shrink-0 rounded-[2px]"
              :style="{ backgroundColor: category.color }"
            />
            <span class="truncate">{{ category.label }}</span>
          </button>
        </li>
      </ul>

      <div class="hidden text-xs text-muted-foreground md:block">
        <template v-if="hoveredCell">
          <strong class="font-medium text-foreground">{{ hoveredCell.genreLabel }}</strong>
          · {{ hoveredCell.emoji ? `${hoveredCell.emoji} ` : '' }}{{ hoveredCell.categoryLabel }}:
          <strong class="font-mono font-semibold tabular-nums text-foreground">
            {{ hoveredCell.count }}
          </strong>
          из
          <span class="font-mono tabular-nums">{{ hoveredCell.rowTotal }}</span>
          ({{ toPercent(hoveredCell.count, hoveredCell.rowTotal) }})
        </template>
        <template v-else-if="hoveredCategory">
          Подсвечено:
          <strong class="font-medium text-foreground">
            {{ hoveredCategory.emoji ? `${hoveredCategory.emoji} ` : ''
            }}{{ hoveredCategory.label }}
          </strong>
        </template>
        <template v-else>Наведи на цвет или полосу · клик открывает раздел</template>
      </div>
    </div>

    <p v-if="!rows.length" class="py-8 text-center text-sm text-muted-foreground">Нет данных</p>

    <template v-else>
      <!-- Десктоп: выровненное табло с фиксированными колонками -->
      <table class="hidden w-full border-collapse md:table">
        <thead>
          <tr class="border-b border-border text-[11px] font-medium text-muted-foreground">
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
            class="border-b border-border/60 transition-colors duration-150 last:border-b-0 hover:bg-secondary/25"
          >
            <td class="py-2.5 pr-3">
              <button
                type="button"
                class="inline-flex cursor-pointer items-center gap-2 rounded-sm text-[13px] font-medium text-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                @click="emit('select-genre', row.genre)"
              >
                <component
                  :is="GENRE_REGISTRY[row.genre].icon"
                  class="size-3.5 shrink-0 text-muted-foreground"
                />
                <span>{{ row.label }}</span>
              </button>
            </td>

            <td class="py-2.5 pr-4 text-right font-mono text-[13px] whitespace-nowrap tabular-nums">
              <span class="inline-grid grid-cols-[2.5rem_2.25rem] items-baseline gap-2 text-right">
                <span class="font-medium text-foreground">{{ rowTotal(row) }}</span>
                <span class="text-[11px] text-muted-foreground">
                  {{ toWholePercent(rowTotal(row), grandTotal) }}
                </span>
              </span>
            </td>

            <td class="py-2.5 pr-4">
              <div class="flex w-full items-center">
                <div
                  class="flex h-6 gap-0.5 overflow-hidden rounded-[5px] bg-secondary/50 transition-[width] duration-200 ease-out"
                  :style="{ width: barWidth(row) }"
                >
                  <button
                    v-for="segment in segmentsFor(row)"
                    :key="segment.key"
                    type="button"
                    class="flex h-full cursor-pointer items-center justify-center overflow-hidden font-mono text-[11px] font-semibold whitespace-nowrap text-white/95 transition-[opacity,filter] duration-150 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    :class="
                      hoveredKey && hoveredKey !== segment.key
                        ? 'opacity-25'
                        : 'hover:brightness-115'
                    "
                    :style="{
                      width: `${segment.share * 100}%`,
                      backgroundColor: segment.color,
                    }"
                    :aria-label="`${row.label} · ${segment.label}: ${segment.count} (${toPercent(segment.count, rowTotal(row))})`"
                    :title="`${row.label} · ${segment.label}: ${segment.count} (${toPercent(segment.count, rowTotal(row))})`"
                    @mouseenter="onSegmentEnter(row, segment)"
                    @mouseleave="onSegmentLeave"
                    @focus="onSegmentEnter(row, segment)"
                    @blur="onSegmentLeave"
                    @click="emit('select-segment', { genre: row.genre, key: segment.key })"
                  >
                    {{ segmentText(row, segment) }}
                  </button>
                </div>
              </div>
            </td>

            <td
              class="py-2.5 text-right font-mono text-[13px] font-semibold whitespace-nowrap tabular-nums text-foreground"
            >
              {{ summaryMetric(row) }}
            </td>
          </tr>
        </tbody>
      </table>

      <!-- Мобилка: touch-friendly строки с понятными подписями без скрытых колонок -->
      <div class="flex flex-col divide-y divide-border/60 md:hidden">
        <div v-for="row in rows" :key="row.genre" class="flex flex-col gap-2 py-3 first:pt-1">
          <div class="flex items-center justify-between gap-2">
            <button
              type="button"
              class="inline-flex min-h-8 cursor-pointer items-center gap-2 text-sm font-medium text-foreground active:opacity-75"
              @click="emit('select-genre', row.genre)"
            >
              <component
                :is="GENRE_REGISTRY[row.genre].icon"
                class="size-4 shrink-0 text-muted-foreground"
              />
              <span>{{ row.label }}</span>
              <ChevronRight class="size-3.5 text-muted-foreground/70" />
            </button>

            <div class="flex items-baseline gap-2.5 font-mono text-xs tabular-nums">
              <span>
                <strong class="font-medium text-foreground">{{ rowTotal(row) }}</strong>
                <span class="ml-1 text-[11px] text-muted-foreground">
                  {{ toWholePercent(rowTotal(row), grandTotal) }}
                </span>
              </span>
              <span class="text-muted-foreground/40">·</span>
              <span class="text-[11px] text-muted-foreground">
                {{ summaryColumnTitle }}
                <strong class="ml-0.5 font-semibold text-foreground">
                  {{ summaryMetric(row) }}
                </strong>
              </span>
            </div>
          </div>

          <div
            class="flex h-7 gap-0.5 overflow-hidden rounded-md bg-secondary/50 transition-[width] duration-200 ease-out"
            :style="{ width: barWidth(row) }"
          >
            <button
              v-for="segment in segmentsFor(row)"
              :key="segment.key"
              type="button"
              class="flex h-full cursor-pointer items-center justify-center overflow-hidden font-mono text-[11px] font-semibold whitespace-nowrap text-white/95 transition-opacity duration-150 active:brightness-115"
              :class="hoveredKey && hoveredKey !== segment.key ? 'opacity-25' : ''"
              :style="{
                width: `${segment.share * 100}%`,
                backgroundColor: segment.color,
              }"
              :aria-label="`${row.label} · ${segment.label}: ${segment.count} (${toPercent(segment.count, rowTotal(row))})`"
              @click="emit('select-segment', { genre: row.genre, key: segment.key })"
            >
              {{ segmentText(row, segment) }}
            </button>
          </div>
        </div>
      </div>
    </template>
  </section>
</template>

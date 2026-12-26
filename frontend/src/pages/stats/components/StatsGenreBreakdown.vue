<script setup lang="ts">
import { computed, ref } from 'vue'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { RecordGenre } from '@/lib/api'
import StatsGenreBreakdownLegend from '@/pages/stats/components/StatsGenreBreakdownLegend.vue'
import StatsGenreBreakdownMobileList from '@/pages/stats/components/StatsGenreBreakdownMobileList.vue'
import StatsGenreBreakdownTable from '@/pages/stats/components/StatsGenreBreakdownTable.vue'
import { buildDisplayBreakdownRows } from '@/pages/stats/stats-aggregates'
import type {
  BreakdownCategory,
  BreakdownMode,
  BreakdownScale,
  DisplayBreakdownRow,
  DisplayBreakdownSegment,
  GenreBreakdownRow,
  HoveredBreakdownCell,
} from '@/pages/stats/constants/stats-constants'

export type { BreakdownMode, BreakdownScale }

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

const scale = ref<BreakdownScale>('pct')
const hoveredCell = ref<HoveredBreakdownCell | null>(null)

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

const displayRows = computed(() =>
  buildDisplayBreakdownRows(props.rows, props.categories, props.mode, scale.value),
)

function onSegmentEnter(payload: { row: DisplayBreakdownRow; segment: DisplayBreakdownSegment }) {
  emit('update:hoveredKey', payload.segment.key)
  hoveredCell.value = {
    genreLabel: payload.row.label,
    categoryLabel: payload.segment.label,
    emoji: payload.segment.emoji,
    count: payload.segment.count,
    rowTotal: payload.row.total,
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
    <div class="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-foreground text-[15px] font-semibold tracking-tight">По жанрам</h2>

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

    <StatsGenreBreakdownLegend
      v-if="displayRows.length"
      :categories="categories"
      :hovered-key="hoveredKey"
      :hovered-cell="hoveredCell"
      :hovered-category="hoveredCategory"
      @hover-enter="onLegendEnter"
      @hover-leave="onLegendLeave"
      @hover-toggle="onLegendToggle"
    />

    <p v-if="!displayRows.length" class="text-muted-foreground py-8 text-center text-sm">
      Нет данных
    </p>

    <template v-else>
      <StatsGenreBreakdownTable
        :rows="displayRows"
        :hovered-key="hoveredKey"
        :count-column-title="countColumnTitle"
        :bar-column-title="barColumnTitle"
        :summary-column-title="summaryColumnTitle"
        @select-genre="emit('select-genre', $event)"
        @select-segment="emit('select-segment', $event)"
        @segment-enter="onSegmentEnter"
        @segment-leave="onSegmentLeave"
      />

      <StatsGenreBreakdownMobileList
        :rows="displayRows"
        :hovered-key="hoveredKey"
        :summary-column-title="summaryColumnTitle"
        @select-genre="emit('select-genre', $event)"
        @select-segment="emit('select-segment', $event)"
      />
    </template>
  </section>
</template>

<script setup lang="ts">
import {
  toPercent,
  type BreakdownCategory,
  type HoveredBreakdownCell,
} from '@/pages/stats/constants/stats-constants'

defineProps<{
  categories: BreakdownCategory[]
  hoveredKey: string | null
  hoveredCell: HoveredBreakdownCell | null
  hoveredCategory: BreakdownCategory | null
}>()

const emit = defineEmits<{
  'hover-enter': [key: string]
  'hover-leave': []
  'hover-toggle': [key: string]
}>()
</script>

<template>
  <div
    class="border-border bg-secondary/35 flex flex-col gap-2 rounded-lg border px-3 py-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-x-4 md:py-2"
  >
    <ul
      class="grid grid-cols-2 gap-x-3 gap-y-2 text-xs md:flex md:flex-wrap md:items-center md:gap-x-4 md:gap-y-1.5"
    >
      <li v-for="category in categories" :key="category.key">
        <button
          type="button"
          class="text-foreground focus-visible:ring-ring inline-flex cursor-pointer items-center gap-1.5 rounded-sm text-left transition-opacity duration-150 focus-visible:ring-2 focus-visible:outline-none"
          :class="hoveredKey && hoveredKey !== category.key ? 'opacity-30' : ''"
          @mouseenter="emit('hover-enter', category.key)"
          @mouseleave="emit('hover-leave')"
          @focus="emit('hover-enter', category.key)"
          @blur="emit('hover-leave')"
          @click="emit('hover-toggle', category.key)"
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

    <div class="text-muted-foreground hidden text-xs md:block">
      <template v-if="hoveredCell">
        <strong class="text-foreground font-medium">{{ hoveredCell.genreLabel }}</strong>
        · {{ hoveredCell.emoji ? `${hoveredCell.emoji} ` : '' }}{{ hoveredCell.categoryLabel }}:
        <strong class="text-foreground font-mono font-semibold tabular-nums">
          {{ hoveredCell.count }}
        </strong>
        из
        <span class="font-mono tabular-nums">{{ hoveredCell.rowTotal }}</span>
        ({{ toPercent(hoveredCell.count, hoveredCell.rowTotal) }})
      </template>
      <template v-else-if="hoveredCategory">
        Подсвечено:
        <strong class="text-foreground font-medium">
          {{ hoveredCategory.emoji ? `${hoveredCategory.emoji} ` : '' }}{{ hoveredCategory.label }}
        </strong>
      </template>
      <template v-else>Наведи на цвет или полосу · клик открывает раздел</template>
    </div>
  </div>
</template>

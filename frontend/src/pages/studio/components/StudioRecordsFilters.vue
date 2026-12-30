<script setup lang="ts">
import { ArrowUpDown, RotateCcw } from '@lucide/vue'
import Search from '@/components/media/Search.vue'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { GENRES } from '@/lib/genre-registry'
import {
  STUDIO_PRESETS,
  STUDIO_SORT_OPTIONS,
  type GenreCounts,
  type PresetCounts,
  type StudioPresetId,
  type StudioSortId,
} from '@/pages/studio/composables/studio-records-helpers'
import type { RecordGenre, RecordGrade, RecordStatus } from '@/lib/api'

const props = defineProps<{
  preset: StudioPresetId | 'custom'
  presetCounts: PresetCounts
  genreFilter: RecordGenre | null
  genreCounts: GenreCounts
  allGenreCounts: GenreCounts
  hasStats: boolean
  statusesFilter: RecordStatus[] | null
  gradeFilter: RecordGrade[] | null
  search: string
  sort: StudioSortId
  hasCustomFilters: boolean
}>()

const emit = defineEmits<{
  'select-preset': [preset: StudioPresetId]
  'select-genre': [genre: RecordGenre | null]
  'update:statusesFilter': [value: RecordStatus[] | null]
  'update:gradeFilter': [value: RecordGrade[] | null]
  'update:search': [value: string]
  'update:sort': [value: StudioSortId]
  reset: []
}>()

function genrePillCount(genre: RecordGenre): number | null {
  if (!props.hasStats) return null
  if (props.preset === 'active') {
    const activeCount = props.genreCounts.byGenre[genre] ?? 0
    return activeCount > 0 ? activeCount : (props.allGenreCounts.byGenre[genre] ?? 0)
  }
  return props.genreCounts.byGenre[genre] ?? 0
}

function isGenreActiveCountZero(genre: RecordGenre): boolean {
  if (props.preset !== 'active' || !props.hasStats) return false
  return (props.genreCounts.byGenre[genre] ?? 0) === 0
}

function handleSortChange(value: unknown) {
  if (typeof value === 'string') {
    emit('update:sort', value as StudioSortId)
  }
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <div
      role="tablist"
      aria-label="Быстрые подборки записей"
      class="inline-flex w-full flex-wrap gap-1 rounded-lg border border-white/[0.08] bg-white/[0.025] p-1 sm:w-fit"
    >
      <button
        v-for="item in STUDIO_PRESETS"
        :key="item.id"
        type="button"
        role="tab"
        :aria-selected="preset === item.id"
        :data-testid="`studio-preset-${item.id}`"
        class="focus-visible:ring-ring inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
        :class="
          preset === item.id
            ? 'text-foreground bg-white/[0.1] ring-1 ring-white/20 ring-inset'
            : 'text-muted-foreground hover:text-foreground hover:bg-white/[0.04]'
        "
        @click="emit('select-preset', item.id)"
      >
        <span>{{ item.label }}</span>
        <span
          v-if="presetCounts[item.id] !== null"
          class="rounded-full px-1.5 py-0.5 text-[0.6875rem] tabular-nums"
          :class="
            preset === item.id
              ? 'bg-background/70 text-foreground'
              : 'text-muted-foreground bg-white/[0.05]'
          "
        >
          {{ presetCounts[item.id] }}
        </span>
      </button>
    </div>

    <div class="flex flex-wrap items-center gap-1.5">
      <Button
        size="sm"
        :variant="genreFilter === null ? 'secondary' : 'ghost'"
        class="h-8 gap-1.5"
        @click="emit('select-genre', null)"
      >
        <span>Все жанры</span>
        <span
          v-if="genreCounts.total !== null"
          class="text-muted-foreground text-[0.6875rem] tabular-nums"
        >
          {{ genreCounts.total }}
        </span>
      </Button>
      <Button
        v-for="entry in GENRES"
        :key="entry.genre"
        size="sm"
        :variant="genreFilter === entry.genre ? 'secondary' : 'ghost'"
        class="h-8 gap-1.5"
        :class="
          isGenreActiveCountZero(entry.genre) && genreFilter !== entry.genre
            ? 'opacity-65 hover:opacity-100'
            : ''
        "
        @click="emit('select-genre', entry.genre)"
      >
        <component :is="entry.icon" class="size-3.5" aria-hidden="true" />
        <span>{{ entry.label }}</span>
        <span
          v-if="genrePillCount(entry.genre) !== null"
          class="text-muted-foreground text-[0.6875rem] tabular-nums"
        >
          {{ genrePillCount(entry.genre) }}
        </span>
      </Button>
    </div>

    <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
      <div class="min-w-0 flex-1">
        <Search
          :value="search"
          :statuses-filter="statusesFilter"
          :grade-filter="gradeFilter"
          @update:value="emit('update:search', $event)"
          @update:statuses-filter="emit('update:statusesFilter', $event)"
          @update:grade-filter="emit('update:gradeFilter', $event)"
        />
      </div>

      <div class="flex items-center gap-2">
        <Select :model-value="sort" @update:model-value="handleSortChange">
          <SelectTrigger
            aria-label="Сортировка записей"
            class="h-9 w-full gap-1.5 border-white/[0.1] bg-white/[0.03] sm:w-[190px]"
          >
            <ArrowUpDown class="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem v-for="opt in STUDIO_SORT_OPTIONS" :key="opt.id" :value="opt.id">
              {{ opt.label }}
            </SelectItem>
          </SelectContent>
        </Select>

        <Button
          v-if="hasCustomFilters"
          variant="ghost"
          size="icon"
          class="text-muted-foreground hover:text-foreground size-9 shrink-0"
          title="Сбросить фильтры"
          aria-label="Сбросить фильтры"
          @click="emit('reset')"
        >
          <RotateCcw class="size-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  </div>
</template>

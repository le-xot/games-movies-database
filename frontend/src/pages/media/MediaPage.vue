<script setup lang="ts">
import { RotateCcw, X } from '@lucide/vue'
import { computed, effectScope, onScopeDispose, shallowRef, watch, type EffectScope } from 'vue'
import { useRoute } from 'vue-router'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import DataCards from '@/components/media/DataCards.vue'
import Search from '@/components/media/Search.vue'
import { Skeleton } from '@/components/ui/skeleton'
import {
  GENRE_REGISTRY,
  type GenreEntry,
  type GenreParamsStore,
  type GenreRecordsStore,
} from '@/lib/genre-registry'
import { GRADE_VOCABULARY, STATUS_VOCABULARY } from '@/lib/record-vocabulary'
import { GENRE_STORES } from '@/pages/media/genre-stores'
import { pluralRu } from '@/utils/plural-ru'
import type { RecordGrade, RecordStatus } from '@/lib/api'

const RECORD_FORMS = ['запись', 'записи', 'записей'] as const

const route = useRoute()

interface GenreMedia {
  entry: GenreEntry
  records: GenreRecordsStore
  params: GenreParamsStore
}

/**
 * Жанровая страница — одна для пяти разделов: метаданные берутся из реестра,
 * запросы и параметры — из карты жанров. Каждый активный жанр живёт в своём
 * `effectScope`, чтобы при переключении `/db/games` ↔ `/db/movie` и при уходе
 * со страницы `defineQuery` корректно снимал/вешал трекинг кэша.
 */
const media = shallowRef<GenreMedia | null>(null)
let genreScope: EffectScope | null = null

function disposeGenreScope() {
  genreScope?.stop()
  genreScope = null
}

watch(
  () => route.meta.genre,
  (genre) => {
    disposeGenreScope()
    if (!genre) {
      media.value = null
      return
    }

    const stores = GENRE_STORES[genre]
    const scope = effectScope()
    genreScope = scope
    media.value =
      scope.run(() => ({
        entry: GENRE_REGISTRY[genre],
        records: stores.useRecords(),
        params: stores.useParams(),
      })) ?? null
  },
  { immediate: true },
)

onScopeDispose(disposeGenreScope)

const items = computed(() => media.value?.records.items ?? [])
const totalCount = computed(() => media.value?.records.total ?? 0)
const activeStatuses = computed(() => media.value?.params.statusesFilter ?? [])
const activeGrades = computed(() => media.value?.params.gradeFilter ?? [])

const hasActiveFilters = computed(() => {
  if (!media.value) return false
  return (
    media.value.params.search.trim().length > 0 ||
    activeStatuses.value.length > 0 ||
    activeGrades.value.length > 0
  )
})

const hasFilterChips = computed(
  () => activeStatuses.value.length > 0 || activeGrades.value.length > 0,
)

const totalLabel = computed(() => {
  const count = totalCount.value
  return `${count} ${pluralRu(count, RECORD_FORMS)}`
})

function removeStatus(status: RecordStatus) {
  if (!media.value) return
  const next = activeStatuses.value.filter((item) => item !== status)
  media.value.params.setStatusFilter(next.length ? next : null)
}

function removeGrade(grade: RecordGrade) {
  if (!media.value) return
  const next = activeGrades.value.filter((item) => item !== grade)
  media.value.params.setGradeFilter(next.length ? next : null)
}

function resetAllFilters() {
  if (!media.value) return
  media.value.params.search = ''
  media.value.params.setStatusFilter(null)
  media.value.params.setGradeFilter(null)
}
</script>

<template>
  <div v-if="media" class="flex h-full flex-col gap-5">
    <ErrorRetry
      v-if="media.records.error"
      message="Не удалось загрузить записи"
      @retry="media.records.retry()"
    />

    <header class="flex flex-col gap-3">
      <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div class="flex items-baseline gap-2.5">
          <h1 class="text-2xl font-semibold tracking-tight text-foreground">
            {{ media.entry.label }}
          </h1>
          <Skeleton
            v-if="media.records.isLoading && items.length === 0"
            class="h-4 w-16"
            aria-hidden="true"
          />
          <span v-else class="text-sm tabular-nums text-muted-foreground">
            {{ totalLabel }}
          </span>
        </div>

        <div class="w-full lg:max-w-lg">
          <Search
            v-model:value="media.params.search"
            :statuses-filter="media.params.statusesFilter"
            :grade-filter="media.params.gradeFilter"
            @update:statuses-filter="media.params.setStatusFilter"
            @update:grade-filter="media.params.setGradeFilter"
          />
        </div>
      </div>

      <div v-if="hasFilterChips" class="flex flex-wrap items-center gap-1.5">
        <button
          v-for="status in activeStatuses"
          :key="`status-${status}`"
          type="button"
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-white/[0.12]"
          @click="removeStatus(status)"
        >
          <span
            class="size-2 rounded-full"
            :style="{ backgroundColor: STATUS_VOCABULARY[status].tone }"
            aria-hidden="true"
          />
          <span>{{ STATUS_VOCABULARY[status].name }}</span>
          <X class="size-3 text-muted-foreground" />
        </button>

        <button
          v-for="grade in activeGrades"
          :key="`grade-${grade}`"
          type="button"
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-white/[0.12]"
          @click="removeGrade(grade)"
        >
          <span>{{ GRADE_VOCABULARY[grade].name }}</span>
          <span>{{ GRADE_VOCABULARY[grade].label }}</span>
          <X class="size-3 text-muted-foreground" />
        </button>

        <button
          type="button"
          class="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
          @click="resetAllFilters"
        >
          <RotateCcw class="size-3" />
          <span>Сбросить</span>
        </button>
      </div>
    </header>

    <DataCards
      :items="items"
      :is-loading="media.records.isLoading"
      :is-loading-next="media.records.isLoadingNext"
      :has-next-page="media.records.hasNextPage"
      :has-episode-column="media.entry.hasEpisodeColumn"
      :suppress-empty-state="!!media.records.error"
      :has-active-filters="hasActiveFilters"
      @load-more="media.records.loadNextPage"
      @reset-filters="resetAllFilters"
    />
  </div>
</template>

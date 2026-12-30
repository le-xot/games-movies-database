<script setup lang="ts">
import { Database, Loader2, Plus } from '@lucide/vue'
import { computed, ref } from 'vue'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useScrollContainer } from '@/composables/use-scroll-container'
import { useStats } from '@/composables/use-stats'
import { GENRE_REGISTRY } from '@/lib/genre-registry'
import StudioAddRecordDialog from '@/pages/studio/components/StudioAddRecordDialog.vue'
import StudioRecordsFilters from '@/pages/studio/components/StudioRecordsFilters.vue'
import StudioRecordsPagination from '@/pages/studio/components/StudioRecordsPagination.vue'
import StudioRecordsTable from '@/pages/studio/components/StudioRecordsTable.vue'
import {
  computeGenreCounts,
  computePresetCounts,
} from '@/pages/studio/composables/studio-records-helpers'
import { useStudioRecords } from '@/pages/studio/composables/use-studio-records'
import { useConfirmDialog } from '@/stores/use-confirm-dialog'
import { useRecordEditor } from '@/stores/use-record-editor'
import { pluralRu } from '@/utils/plural-ru'
import type { RecordEntity, RecordGenre, RecordGrade, RecordStatus } from '@/lib/api'

const RECORD_FORMS = ['запись', 'записи', 'записей'] as const

const {
  records,
  total,
  page,
  limit,
  totalPages,
  rangeStart,
  rangeEnd,
  preset,
  genreFilter,
  statusesFilter,
  gradeFilter,
  search,
  sort,
  isLoading,
  isFetching,
  isCreating,
  error,
  hasCustomFilters,
  fetchRecords,
  selectPreset,
  selectGenre,
  setStatusesFilter,
  setGradeFilter,
  setSort,
  setPage,
  setLimit,
  resetFilters,
  createFromLink,
  updateRecord,
  deleteRecord,
} = useStudioRecords()

const statsStore = useStats()
const dialog = useConfirmDialog()
const recordEditor = useRecordEditor()
const scrollContainer = useScrollContainer()

const presetCounts = computed(() => computePresetCounts(statsStore.stats))
const genreCounts = computed(() => computeGenreCounts(statsStore.stats, statusesFilter.value))
const allGenreCounts = computed(() => computeGenreCounts(statsStore.stats, null))

const countLabel = computed(() => {
  if (isLoading.value || error.value) return ''
  if (total.value === 0) return '0 записей'
  if (totalPages.value > 1) {
    return `${rangeStart.value}–${rangeEnd.value} из ${total.value}`
  }
  return `${total.value} ${pluralRu(total.value, RECORD_FORMS)}`
})

const addOpen = ref(false)

async function submitAdd(payload: { link: string; status: RecordStatus }) {
  const created = await createFromLink(payload.link, payload.status)
  if (created) addOpen.value = false
}

function handleGenreClick(genre: RecordGenre | null) {
  if (genre === null) {
    selectGenre(null)
    return
  }

  const countInCurrentPreset = genreCounts.value.byGenre[genre] ?? 0
  const totalInGenre = allGenreCounts.value.byGenre[genre] ?? 0
  const shouldBroaden = preset.value === 'active' && countInCurrentPreset === 0 && totalInGenre > 0

  selectGenre(genre, { broadenIfEmpty: shouldBroaden })
}

function goToPage(nextPage: number) {
  setPage(nextPage)
  scrollContainer.value?.scrollTo({ top: 0, behavior: 'smooth' })
}

function confirmDelete(item: RecordEntity) {
  const genreEntry = item.genre ? GENRE_REGISTRY[item.genre] : null
  dialog.openConfirm({
    title: genreEntry?.deleteConfirmTitle ?? 'Удалить запись?',
    description: `Точно удалить «${item.title}»?`,
    destructive: true,
    onConfirm: async () => {
      const deleted = await deleteRecord(item.id)
      if (!deleted) throw new Error('Delete failed')
    },
  })
}

function handleStatusUpdate(item: RecordEntity, status: RecordStatus | undefined) {
  void updateRecord(item.id, { status }, item)
}

function handleGradeUpdate(item: RecordEntity, grade: RecordGrade | undefined) {
  void updateRecord(item.id, { grade: grade ?? null }, item)
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <header class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div class="flex flex-col gap-1">
        <div class="flex items-baseline gap-2.5">
          <h1 class="text-2xl font-semibold tracking-tight">Записи</h1>
          <Skeleton v-if="isLoading" class="h-4 w-16" aria-hidden="true" />
          <span v-else-if="countLabel" class="text-muted-foreground text-sm tabular-nums">
            {{ countLabel }}
          </span>
          <Loader2
            v-if="isFetching && !isLoading"
            class="text-muted-foreground size-3.5 animate-spin"
            aria-label="Обновление списка"
          />
        </div>
        <p class="text-muted-foreground text-sm">
          Управление каталогом: актуальные записи в работе и быстрый поиск по всему архиву.
        </p>
      </div>

      <Button class="gap-1.5 self-start sm:self-auto" @click="addOpen = true">
        <Plus class="size-4" />
        <span>Добавить по ссылке</span>
      </Button>
    </header>

    <StudioRecordsFilters
      :preset="preset"
      :preset-counts="presetCounts"
      :genre-filter="genreFilter"
      :genre-counts="genreCounts"
      :all-genre-counts="allGenreCounts"
      :has-stats="Boolean(statsStore.stats)"
      :statuses-filter="statusesFilter"
      :grade-filter="gradeFilter"
      :search="search"
      :sort="sort"
      :has-custom-filters="hasCustomFilters"
      @select-preset="selectPreset"
      @select-genre="handleGenreClick"
      @update:statuses-filter="setStatusesFilter"
      @update:grade-filter="setGradeFilter"
      @update:search="search = $event"
      @update:sort="setSort"
      @reset="resetFilters"
    />

    <Card
      v-if="isLoading"
      class="divide-y divide-white/[0.07] overflow-hidden border-white/[0.08] bg-white/[0.025] shadow-none"
    >
      <div v-for="n in 8" :key="n" class="flex items-center gap-3 px-3 py-2.5">
        <Skeleton class="h-11 w-8 shrink-0 rounded" />
        <div class="flex flex-1 flex-col gap-1.5">
          <Skeleton class="h-4 w-52" />
          <Skeleton class="h-3 w-24" />
        </div>
        <Skeleton class="hidden h-7 w-24 rounded-full sm:block" />
        <Skeleton class="hidden h-7 w-16 rounded-full sm:block" />
      </div>
    </Card>

    <ErrorRetry
      v-else-if="error"
      variant="block"
      :message="error"
      @retry="fetchRecords({ initialSkeleton: true })"
    />

    <div
      v-else-if="records.length === 0"
      class="flex flex-col items-center justify-center gap-4 rounded-xl border border-white/[0.08] bg-white/[0.02] px-6 py-16 text-center"
    >
      <span
        class="flex size-11 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.04]"
      >
        <Database class="text-muted-foreground size-5" aria-hidden="true" />
      </span>
      <p class="text-muted-foreground max-w-md text-sm">
        <template v-if="preset === 'active' && !hasCustomFilters">
          Сейчас в процессе и очереди пусто — отличное время выбрать следующий тайтл.
        </template>
        <template v-else>Записей по таким фильтрам не нашлось.</template>
      </p>
      <div class="flex flex-wrap items-center justify-center gap-2">
        <Button
          v-if="preset === 'active'"
          variant="secondary"
          size="sm"
          @click="selectPreset('all')"
        >
          <span>Открыть весь архив</span>
          <span v-if="presetCounts.all !== null" class="tabular-nums">
            ({{ presetCounts.all }})
          </span>
        </Button>
        <Button v-if="hasCustomFilters" variant="outline" size="sm" @click="resetFilters">
          Сбросить фильтры
        </Button>
        <Button size="sm" class="gap-1.5" @click="addOpen = true">
          <Plus class="size-3.5" aria-hidden="true" />
          <span>Добавить по ссылке</span>
        </Button>
      </div>
    </div>

    <div v-else class="flex flex-col gap-3">
      <StudioRecordsTable
        :records="records"
        :is-fetching="isFetching"
        @edit="recordEditor.open($event)"
        @delete="confirmDelete"
        @update-status="handleStatusUpdate"
        @update-grade="handleGradeUpdate"
      />

      <StudioRecordsPagination
        :page="page"
        :limit="limit"
        :total="total"
        :total-pages="totalPages"
        :range-start="rangeStart"
        :range-end="rangeEnd"
        @update:page="goToPage"
        @update:limit="setLimit"
      />
    </div>

    <StudioAddRecordDialog v-model:open="addOpen" :is-creating="isCreating" @submit="submitAdd" />
  </div>
</template>

<script setup lang="ts">
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from '@lucide/vue'
import { computed, ref } from 'vue'
import { useDialog } from '@/components/dialog/composables/use-dialog'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import BadgePopover from '@/components/media/badge/BadgePopover.vue'
import MediaPoster from '@/components/media/MediaPoster.vue'
import Search from '@/components/media/Search.vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useScrollContainer } from '@/composables/use-scroll-container'
import { RecordStatus, type RecordEntity, type RecordGenre, type RecordGrade } from '@/lib/api'
import { GENRE_REGISTRY, GENRES } from '@/lib/genre-registry'
import { STATUS_VOCABULARY } from '@/lib/record-vocabulary'
import { useStats } from '@/pages/stats/composables/use-stats'
import {
  buildPageRange,
  computeGenreCounts,
  computePresetCounts,
  STUDIO_PAGE_SIZES,
  STUDIO_PRESETS,
  STUDIO_SORT_OPTIONS,
  type StudioPageSize,
  type StudioSortId,
} from '@/pages/studio/composables/studio-records-helpers'
import { useStudioRecords } from '@/pages/studio/composables/use-studio-records'
import { useRecordEditor } from '@/stores/use-record-editor'
import { pluralRu } from '@/utils/plural-ru'

const RECORD_FORMS = ['запись', 'записи', 'записей'] as const
const CREATE_STATUS_OPTIONS = [
  RecordStatus.QUEUE,
  RecordStatus.PROGRESS,
  RecordStatus.DONE,
  RecordStatus.DROP,
] as const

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
const dialog = useDialog()
const recordEditor = useRecordEditor()
const scrollContainer = useScrollContainer()

const presetCounts = computed(() => computePresetCounts(statsStore.stats))
const genreCounts = computed(() => computeGenreCounts(statsStore.stats, statusesFilter.value))
const allGenreCounts = computed(() => computeGenreCounts(statsStore.stats, null))

const pageRange = computed(() => buildPageRange(page.value, totalPages.value))

const countLabel = computed(() => {
  if (isLoading.value || error.value) return ''
  if (total.value === 0) return '0 записей'
  if (totalPages.value > 1) {
    return `${rangeStart.value}–${rangeEnd.value} из ${total.value}`
  }
  return `${total.value} ${pluralRu(total.value, RECORD_FORMS)}`
})

const addOpen = ref(false)
const newLink = ref('')
const newStatus = ref<RecordStatus>(RecordStatus.QUEUE)

function openAddDialog() {
  newLink.value = ''
  newStatus.value = RecordStatus.QUEUE
  addOpen.value = true
}

async function submitAdd() {
  if (!newLink.value.trim() || isCreating.value) return
  const created = await createFromLink(newLink.value, newStatus.value)
  if (created) {
    addOpen.value = false
    newLink.value = ''
  }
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

function genrePillCount(genre: RecordGenre): number | null {
  if (!statsStore.stats) return null
  if (preset.value === 'active') {
    const activeCount = genreCounts.value.byGenre[genre] ?? 0
    return activeCount > 0 ? activeCount : (allGenreCounts.value.byGenre[genre] ?? 0)
  }
  return genreCounts.value.byGenre[genre] ?? 0
}

function isGenreActiveCountZero(genre: RecordGenre): boolean {
  if (preset.value !== 'active' || !statsStore.stats) return false
  return (genreCounts.value.byGenre[genre] ?? 0) === 0
}

function goToPage(nextPage: number) {
  setPage(nextPage)
  scrollContainer.value?.scrollTo({ top: 0, behavior: 'smooth' })
}

function handleSortChange(value: unknown) {
  if (typeof value === 'string') {
    setSort(value as StudioSortId)
  }
}

function handleLimitChange(value: unknown) {
  const num = Number(value)
  if ((STUDIO_PAGE_SIZES as readonly number[]).includes(num)) {
    setLimit(num as StudioPageSize)
  }
}

function handleNewStatusChange(value: unknown) {
  if (typeof value === 'string') {
    newStatus.value = value as RecordStatus
  }
}

function confirmDelete(item: RecordEntity) {
  const genreEntry = item.genre ? GENRE_REGISTRY[item.genre] : null
  dialog.openDialog({
    title: genreEntry?.deleteConfirmTitle ?? 'Удалить запись?',
    description: `Вы уверены, что хотите удалить «${item.title}»?`,
    onSubmit: () => deleteRecord(item.id),
  })
}

function genreLabel(genre: RecordGenre | null): string {
  return genre ? GENRE_REGISTRY[genre].label : 'Без жанра'
}

function hasEpisodeColumn(genre: RecordGenre | null): boolean {
  return genre ? GENRE_REGISTRY[genre].hasEpisodeColumn : false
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
          <span v-if="countLabel" class="text-sm text-muted-foreground">{{ countLabel }}</span>
          <Loader2
            v-if="isFetching"
            class="size-3.5 animate-spin text-muted-foreground"
            aria-label="Обновление списка"
          />
        </div>
        <p class="text-sm text-muted-foreground">
          Управление каталогом: актуальные записи в работе и быстрый поиск по всему архиву.
        </p>
      </div>

      <Button class="gap-1.5 self-start sm:self-auto" @click="openAddDialog">
        <Plus class="size-4" />
        <span>Добавить по ссылке</span>
      </Button>
    </header>

    <div class="flex flex-col gap-3">
      <!-- Пресеты статусов -->
      <div
        role="tablist"
        aria-label="Быстрые подборки записей"
        class="inline-flex w-full flex-wrap gap-1 rounded-lg border border-border bg-card/60 p-1 sm:w-fit"
      >
        <button
          v-for="item in STUDIO_PRESETS"
          :key="item.id"
          role="tab"
          :aria-selected="preset === item.id"
          :data-testid="`studio-preset-${item.id}`"
          class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors"
          :class="
            preset === item.id
              ? 'bg-secondary text-foreground shadow-xs'
              : 'text-muted-foreground hover:bg-white/[0.04] hover:text-foreground'
          "
          @click="selectPreset(item.id)"
        >
          <span>{{ item.label }}</span>
          <span
            v-if="presetCounts[item.id] !== null"
            class="rounded-full px-1.5 py-0.5 text-[0.6875rem] tabular-nums"
            :class="
              preset === item.id
                ? 'bg-background/70 text-foreground'
                : 'bg-white/[0.05] text-muted-foreground'
            "
          >
            {{ presetCounts[item.id] }}
          </span>
        </button>
      </div>

      <!-- Фильтр по жанрам со счётчиками -->
      <div class="flex flex-wrap items-center gap-1.5">
        <Button
          size="sm"
          :variant="genreFilter === null ? 'secondary' : 'ghost'"
          class="h-8 gap-1.5"
          @click="handleGenreClick(null)"
        >
          <span>Все жанры</span>
          <span
            v-if="genreCounts.total !== null"
            class="text-[0.6875rem] tabular-nums text-muted-foreground"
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
          @click="handleGenreClick(entry.genre)"
        >
          <component :is="entry.icon" class="size-3.5" />
          <span>{{ entry.label }}</span>
          <span
            v-if="genrePillCount(entry.genre) !== null"
            class="text-[0.6875rem] tabular-nums text-muted-foreground"
          >
            {{ genrePillCount(entry.genre) }}
          </span>
        </Button>
      </div>

      <!-- Поиск, детальные фильтры и сортировка -->
      <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div class="min-w-0 flex-1">
          <Search
            v-model:value="search"
            :statuses-filter="statusesFilter"
            :grade-filter="gradeFilter"
            @update:statuses-filter="setStatusesFilter"
            @update:grade-filter="setGradeFilter"
          />
        </div>

        <div class="flex items-center gap-2">
          <Select :model-value="sort" @update:model-value="handleSortChange">
            <SelectTrigger class="h-10 w-full gap-1.5 sm:w-[190px]">
              <ArrowUpDown class="size-3.5 shrink-0 text-muted-foreground" />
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
            class="size-10 shrink-0 text-muted-foreground hover:text-foreground"
            title="Сбросить фильтры"
            @click="resetFilters"
          >
            <RotateCcw class="size-4" />
          </Button>
        </div>
      </div>
    </div>

    <!-- Состояние загрузки -->
    <Card v-if="isLoading" class="divide-y divide-border/60 overflow-hidden">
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

    <!-- Пустое состояние -->
    <Card
      v-else-if="records.length === 0"
      class="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center"
    >
      <p class="text-sm text-muted-foreground">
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
          Открыть весь архив
          <template v-if="presetCounts.all !== null"> ({{ presetCounts.all }})</template>
        </Button>
        <Button v-if="hasCustomFilters" variant="outline" size="sm" @click="resetFilters">
          Сбросить фильтры
        </Button>
        <Button size="sm" class="gap-1.5" @click="openAddDialog">
          <Plus class="size-3.5" />
          <span>Добавить по ссылке</span>
        </Button>
      </div>
    </Card>

    <!-- Компактная таблица записей -->
    <div v-else class="flex flex-col gap-3">
      <Card
        class="overflow-hidden transition-opacity"
        :class="isFetching ? 'opacity-65' : 'opacity-100'"
      >
        <div
          class="hidden grid-cols-[minmax(0,1fr)_136px_112px_84px] items-center gap-3 border-b border-border/80 bg-white/[0.02] px-3 py-2 text-[0.6875rem] font-medium uppercase tracking-wider text-muted-foreground md:grid"
        >
          <span>Запись</span>
          <span>Статус</span>
          <span>Оценка</span>
          <span class="text-right">Действия</span>
        </div>

        <div class="divide-y divide-border/60">
          <div
            v-for="item in records"
            :key="item.id"
            data-testid="studio-record-row"
            class="flex flex-col gap-2.5 px-3 py-2.5 transition-colors hover:bg-white/[0.025] md:grid md:grid-cols-[minmax(0,1fr)_136px_112px_84px] md:items-center md:gap-3"
          >
            <div class="flex min-w-0 items-center gap-3">
              <button
                type="button"
                class="shrink-0 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title="Открыть редактор записи"
                @click="recordEditor.open(item)"
              >
                <MediaPoster
                  :url="item.posterUrl"
                  :label="item.title.slice(0, 2).toUpperCase()"
                  class="h-11 w-8 rounded"
                />
              </button>

              <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                <div class="flex items-center gap-1.5">
                  <a
                    :href="item.link"
                    target="_blank"
                    rel="noopener"
                    class="truncate text-sm font-medium hover:underline"
                    :title="item.title"
                  >
                    {{ item.title }}
                  </a>
                  <ExternalLink class="size-3 shrink-0 text-muted-foreground/70" />
                </div>

                <div class="flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline" class="h-5 px-1.5 text-[0.6875rem] font-normal">
                    {{ genreLabel(item.genre) }}
                  </Badge>
                  <Badge
                    v-if="hasEpisodeColumn(item.genre) && item.episode"
                    variant="secondary"
                    class="h-5 px-1.5 text-[0.6875rem] font-normal"
                  >
                    {{ item.episode }}
                  </Badge>
                </div>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2 md:contents">
              <div>
                <BadgePopover
                  :value="item.status ?? undefined"
                  kind="status"
                  compact
                  editable
                  @update="handleStatusUpdate(item, $event)"
                />
              </div>

              <div>
                <BadgePopover
                  :value="item.grade ?? undefined"
                  kind="grade"
                  compact
                  editable
                  @update="handleGradeUpdate(item, $event)"
                />
              </div>

              <div class="ml-auto flex items-center justify-end gap-1 md:ml-0">
                <Button
                  variant="ghost"
                  size="icon"
                  class="size-8 text-muted-foreground hover:text-foreground"
                  title="Редактировать запись"
                  data-testid="record-action-edit"
                  @click="recordEditor.open(item)"
                >
                  <Pencil class="size-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  class="size-8 text-muted-foreground hover:text-destructive"
                  title="Удалить запись"
                  data-testid="record-action-delete"
                  @click="confirmDelete(item)"
                >
                  <Trash2 class="size-4" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      </Card>

      <!-- Пагинация и размер страницы -->
      <div
        v-if="total > 0"
        class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div class="flex items-center gap-2.5 text-xs text-muted-foreground">
          <span class="tabular-nums">Показано {{ rangeStart }}–{{ rangeEnd }} из {{ total }}</span>
          <Select :model-value="String(limit)" @update:model-value="handleLimitChange">
            <SelectTrigger class="h-8 w-[108px] text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem v-for="size in STUDIO_PAGE_SIZES" :key="size" :value="String(size)">
                {{ size }} на стр.
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <nav
          v-if="totalPages > 1"
          aria-label="Страницы списка записей"
          class="flex items-center gap-1"
        >
          <Button
            variant="outline"
            size="icon"
            class="size-8"
            :disabled="page <= 1"
            aria-label="Предыдущая страница"
            @click="goToPage(page - 1)"
          >
            <ChevronLeft class="size-4" />
          </Button>

          <template v-for="(entry, idx) in pageRange" :key="`${entry}-${idx}`">
            <span
              v-if="entry === 'ellipsis'"
              class="flex size-8 items-center justify-center text-xs text-muted-foreground"
            >
              …
            </span>
            <Button
              v-else
              size="sm"
              :variant="entry === page ? 'secondary' : 'ghost'"
              class="size-8 p-0 text-xs tabular-nums"
              :aria-current="entry === page ? 'page' : undefined"
              @click="goToPage(entry)"
            >
              {{ entry }}
            </Button>
          </template>

          <Button
            variant="outline"
            size="icon"
            class="size-8"
            :disabled="page >= totalPages"
            aria-label="Следующая страница"
            @click="goToPage(page + 1)"
          >
            <ChevronRight class="size-4" />
          </Button>
        </nav>
      </div>
    </div>

    <Dialog v-model:open="addOpen">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Добавить запись по ссылке</DialogTitle>
        </DialogHeader>
        <div class="flex flex-col gap-3">
          <Input
            v-model="newLink"
            placeholder="https://store.steampowered.com/app/... или Кинопоиск / IGDB / IMDb"
            @keydown.enter="submitAdd"
          />
          <Select :model-value="newStatus" @update:model-value="handleNewStatusChange">
            <SelectTrigger>
              <SelectValue placeholder="Статус" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem v-for="status in CREATE_STATUS_OPTIONS" :key="status" :value="status">
                {{ STATUS_VOCABULARY[status].name }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button variant="outline" @click="addOpen = false">Отмена</Button>
          <Button :disabled="!newLink.trim() || isCreating" @click="submitAdd">
            <Loader2 v-if="isCreating" class="mr-2 size-4 animate-spin" />
            <span>Добавить</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>

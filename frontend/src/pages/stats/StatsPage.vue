<script setup lang="ts">
import { BarChart3 } from '@lucide/vue'
import { computed, ref, toRefs } from 'vue'
import { useRouter } from 'vue-router'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import { useStats } from '@/composables/use-stats'
import { RecordGenre, RecordGrade, RecordStatus } from '@/lib/api'
import { GENRE_REGISTRY } from '@/lib/genre-registry'
import { GRADE_VOCABULARY, STATUS_VOCABULARY } from '@/lib/record-vocabulary'
import StatsArchiveHeader from '@/pages/stats/components/StatsArchiveHeader.vue'
import StatsGenreBreakdown, {
  type BreakdownMode,
} from '@/pages/stats/components/StatsGenreBreakdown.vue'
import StatsGradeMirror from '@/pages/stats/components/StatsGradeMirror.vue'
import {
  ACTIVE_STATUS_ORDER,
  ARCHIVE_STATUS_ORDER,
  GRADE_COLORS,
  GRADE_ORDER,
  STATUS_COLORS,
  STATUS_ORDER,
  type BreakdownCategory,
  type GradeComparisonRow,
  type StatusSegment,
} from '@/pages/stats/constants/stats-constants'
import { buildBreakdownRows, sumCounts, type BreakdownEntry } from '@/pages/stats/stats-aggregates'
import { ROUTER_PATHS } from '@/router/router-paths'

const router = useRouter()
const statsStore = useStats()
const { stats, isLoading, error } = toRefs(statsStore)

const total = computed(() => stats.value?.total ?? 0)
const byStatus = computed(() => stats.value?.byStatus ?? [])
const byGrade = computed(() => stats.value?.byGrade ?? [])
const byFriendsGrade = computed(() => stats.value?.byFriendsGrade ?? [])

const ratedTotal = computed(() => sumCounts(byGrade.value))
const friendsVotes = computed(() => sumCounts(byFriendsGrade.value))

function buildStatusSegments(order: readonly RecordStatus[]): StatusSegment[] {
  return order.map((status) => ({
    status,
    label: STATUS_VOCABULARY[status].name,
    color: STATUS_COLORS[status],
    count: byStatus.value.find((item) => item.status === status)?.count ?? 0,
  }))
}

const archiveSegments = computed<StatusSegment[]>(() => buildStatusSegments(ARCHIVE_STATUS_ORDER))
const activeSegments = computed<StatusSegment[]>(() => buildStatusSegments(ACTIVE_STATUS_ORDER))

const gradeComparisonRows = computed<GradeComparisonRow[]>(() =>
  GRADE_ORDER.map((grade) => ({
    grade,
    emoji: GRADE_VOCABULARY[grade].name,
    label: GRADE_VOCABULARY[grade].label ?? GRADE_VOCABULARY[grade].name,
    color: GRADE_COLORS[grade],
    myCount: byGrade.value.find((item) => item.grade === grade)?.count ?? 0,
    friendsCount: byFriendsGrade.value.find((item) => item.grade === grade)?.count ?? 0,
  })),
)

const breakdownMode = ref<BreakdownMode>('grade')
const hoveredKey = ref<string | null>(null)

const hoveredGrade = computed<RecordGrade | null>({
  get: () => {
    if (breakdownMode.value === 'status') return null
    return GRADE_ORDER.includes(hoveredKey.value as RecordGrade)
      ? (hoveredKey.value as RecordGrade)
      : null
  },
  set: (value) => {
    hoveredKey.value = value
  },
})

const breakdownEntries = computed<BreakdownEntry[]>(() => {
  if (breakdownMode.value === 'status') {
    return (stats.value?.byGenreStatus ?? []).map((item) => ({
      genre: item.genre,
      key: item.status,
      count: item.count,
    }))
  }
  if (breakdownMode.value === 'friends') {
    return (stats.value?.byFriendsGenreGrade ?? []).map((item) => ({
      genre: item.genre,
      key: item.grade,
      count: item.count,
    }))
  }
  return (stats.value?.byGenreGrade ?? []).map((item) => ({
    genre: item.genre,
    key: item.grade,
    count: item.count,
  }))
})

const breakdownCategories = computed<BreakdownCategory[]>(() => {
  const categories: BreakdownCategory[] =
    breakdownMode.value === 'status'
      ? STATUS_ORDER.map((status) => ({
          key: status,
          label: STATUS_VOCABULARY[status].name,
          color: STATUS_COLORS[status],
        }))
      : GRADE_ORDER.map((grade) => ({
          key: grade,
          emoji: GRADE_VOCABULARY[grade].name,
          label: GRADE_VOCABULARY[grade].label ?? GRADE_VOCABULARY[grade].name,
          color: GRADE_COLORS[grade],
        }))

  return categories.filter((category) =>
    breakdownEntries.value.some((entry) => entry.key === category.key && entry.count > 0),
  )
})

const breakdownRows = computed(() =>
  buildBreakdownRows(breakdownEntries.value, breakdownCategories.value),
)

const isInitialLoading = computed(() => isLoading.value && !stats.value)
const isEmpty = computed(() => !isInitialLoading.value && !error.value && total.value === 0)

async function handleSelectGenre(genre: RecordGenre) {
  const paramsStore = await GENRE_REGISTRY[genre].loadParams()
  paramsStore.setGradeFilter(null)
  paramsStore.setStatusFilter(null)
  void router.push(GENRE_REGISTRY[genre].path)
}

async function handleSelectSegment(payload: { genre: RecordGenre; key: string }) {
  if (breakdownMode.value === 'friends') {
    void router.push(ROUTER_PATHS.friends)
    return
  }

  const paramsStore = await GENRE_REGISTRY[payload.genre].loadParams()
  if (breakdownMode.value === 'status') {
    paramsStore.setStatusFilter([payload.key as RecordStatus])
    paramsStore.setGradeFilter(null)
  } else {
    paramsStore.setGradeFilter([payload.key as RecordGrade])
    paramsStore.setStatusFilter(null)
  }
  void router.push(GENRE_REGISTRY[payload.genre].path)
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <h1 class="sr-only">Статистика</h1>

    <template v-if="isInitialLoading">
      <div class="border-border flex flex-col gap-4 border-b pb-6">
        <div class="flex items-baseline justify-between gap-4">
          <div class="bg-secondary h-10 w-48 animate-pulse rounded" />
          <div class="bg-secondary h-4 w-44 animate-pulse rounded" />
        </div>
        <div class="grid grid-cols-1 gap-4 md:grid-cols-[1fr_14rem]">
          <div class="bg-secondary h-7 animate-pulse rounded-md" />
          <div class="bg-secondary h-7 animate-pulse rounded-md" />
        </div>
        <div class="bg-secondary/70 h-4 w-80 animate-pulse rounded" />
      </div>

      <div class="border-border flex flex-col gap-3 border-b pb-6">
        <div class="bg-secondary h-5 w-44 animate-pulse rounded" />
        <div v-for="n in 4" :key="n" class="bg-secondary/60 h-6 animate-pulse rounded" />
      </div>

      <div class="flex flex-col gap-3">
        <div class="bg-secondary h-5 w-32 animate-pulse rounded" />
        <div class="bg-secondary/45 h-10 animate-pulse rounded-lg" />
        <div v-for="n in 5" :key="n" class="bg-secondary/50 h-8 animate-pulse rounded" />
      </div>
    </template>

    <ErrorRetry v-else-if="error" variant="block" :message="error" @retry="statsStore.refetch()" />

    <div
      v-else-if="isEmpty"
      class="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] px-6 py-16 text-center"
    >
      <div
        class="text-muted-foreground flex size-11 items-center justify-center rounded-full border border-white/10 bg-white/[0.04]"
      >
        <BarChart3 class="size-5" aria-hidden="true" />
      </div>
      <div class="flex flex-col gap-1">
        <p class="text-foreground text-sm font-medium">Пока нечего считать</p>
        <p class="text-muted-foreground text-xs">В кладовке пока нет записей</p>
      </div>
    </div>

    <template v-else>
      <StatsArchiveHeader
        :total="total"
        :rated-total="ratedTotal"
        :friends-votes="friendsVotes"
        :archive-segments="archiveSegments"
        :active-segments="activeSegments"
      />

      <StatsGradeMirror
        v-model:hovered-grade="hoveredGrade"
        :rows="gradeComparisonRows"
        :my-total="ratedTotal"
        :friends-total="friendsVotes"
      />

      <StatsGenreBreakdown
        v-model:mode="breakdownMode"
        v-model:hovered-key="hoveredKey"
        :rows="breakdownRows"
        :categories="breakdownCategories"
        @select-genre="handleSelectGenre"
        @select-segment="handleSelectSegment"
      />

      <p class="text-muted-foreground text-xs text-pretty">
        Оценки друзей считаются без записей «Не интересно» и советов.
      </p>
    </template>
  </div>
</template>

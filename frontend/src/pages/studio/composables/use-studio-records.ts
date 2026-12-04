import { watchDebounced } from '@vueuse/core'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter, type LocationQueryRaw } from 'vue-router'
import { useRecordMutations } from '@/composables/use-record-mutations'
import {
  RecordType,
  unwrap,
  type RecordEntity,
  type RecordGenre,
  type RecordGrade,
  type RecordStatus,
  type RecordUpdateDTO,
} from '@/lib/api'
import {
  DEFAULT_STUDIO_PAGE_SIZE,
  DEFAULT_STUDIO_PRESET,
  DEFAULT_STUDIO_SORT,
  detectPreset,
  getPresetEntry,
  getSortEntry,
  parseStudioQuery,
  serializeStudioQuery,
  type StudioPageSize,
  type StudioPresetId,
  type StudioRecordsFilterState,
  type StudioSortId,
} from '@/pages/studio/composables/studio-records-helpers'
import { useApi } from '@/stores/use-api'
import { useRecordEditor } from '@/stores/use-record-editor'
import { parseApiError } from '@/utils/api-error'

function sameQuery(a: LocationQueryRaw, b: Record<string, unknown>): boolean {
  const keysA = Object.keys(a).sort()
  const keysB = Object.keys(b)
    .filter((key) => b[key] !== undefined && b[key] !== null)
    .sort()
  if (keysA.length !== keysB.length) return false
  return keysA.every((key, idx) => key === keysB[idx] && String(a[key]) === String(b[key]))
}

export function useStudioRecords() {
  const api = useApi()
  const route = useRoute()
  const router = useRouter()
  const mutations = useRecordMutations()
  const recordEditor = useRecordEditor()

  const initial = parseStudioQuery(route.query)

  const records = ref<RecordEntity[]>([])
  const total = ref(0)
  const page = ref(initial.page)
  const limit = ref<StudioPageSize>(initial.limit)
  const genreFilter = ref<RecordGenre | null>(initial.genre)
  const statusesFilter = ref<RecordStatus[] | null>(initial.statuses)
  const gradeFilter = ref<RecordGrade[] | null>(initial.grades)
  const search = ref(initial.search)
  const sort = ref<StudioSortId>(initial.sort)

  const isLoading = ref(true)
  const isFetching = ref(false)
  const isCreating = ref(false)
  const error = ref<string | null>(null)

  let requestSeq = 0
  let syncingFromRoute = false

  const preset = computed(() => detectPreset(statusesFilter.value))
  const totalPages = computed(() => Math.max(1, Math.ceil(total.value / limit.value)))

  const rangeStart = computed(() => (total.value === 0 ? 0 : (page.value - 1) * limit.value + 1))
  const rangeEnd = computed(() => Math.min(page.value * limit.value, total.value))

  const hasCustomFilters = computed(
    () =>
      genreFilter.value !== null ||
      (gradeFilter.value?.length ?? 0) > 0 ||
      search.value.trim().length > 0 ||
      sort.value !== DEFAULT_STUDIO_SORT ||
      preset.value === 'custom',
  )

  function currentFilterState(): StudioRecordsFilterState {
    return {
      preset: preset.value,
      genre: genreFilter.value,
      statuses: statusesFilter.value,
      grades: gradeFilter.value,
      search: search.value,
      sort: sort.value,
      page: page.value,
      limit: limit.value,
    }
  }

  function syncUrl() {
    if (syncingFromRoute) return
    const nextQuery = serializeStudioQuery(currentFilterState())
    if (sameQuery(nextQuery, route.query)) return
    void router.replace({ query: nextQuery })
  }

  async function fetchRecords(options: { initialSkeleton?: boolean } = {}) {
    const seq = ++requestSeq
    if (options.initialSkeleton || records.value.length === 0) {
      isLoading.value = true
    } else {
      isFetching.value = true
    }
    error.value = null

    const sortEntry = getSortEntry(sort.value)

    try {
      const data = await unwrap(
        api.records.get({
          query: {
            page: page.value,
            limit: limit.value,
            type: RecordType.WRITTEN,
            orderBy: sortEntry.orderBy,
            direction: sortEntry.direction,
            ...(genreFilter.value ? { genre: genreFilter.value } : {}),
            ...(statusesFilter.value?.length ? { status: statusesFilter.value } : {}),
            ...(gradeFilter.value?.length ? { grade: gradeFilter.value } : {}),
            ...(search.value.trim() ? { search: search.value.trim() } : {}),
          },
        }),
      )

      if (seq !== requestSeq) return

      records.value = data.records
      total.value = data.total

      const maxPage = Math.max(1, Math.ceil(data.total / limit.value))
      if (page.value > maxPage) {
        page.value = maxPage
        syncUrl()
        await fetchRecords()
      }
    } catch (err) {
      if (seq !== requestSeq) return
      error.value = await parseApiError(err, 'Не удалось загрузить записи')
    } finally {
      if (seq === requestSeq) {
        isLoading.value = false
        isFetching.value = false
      }
    }
  }

  function selectPreset(nextPreset: StudioPresetId) {
    const entry = getPresetEntry(nextPreset)
    statusesFilter.value = entry.statuses ? [...entry.statuses] : null
    page.value = 1
    syncUrl()
    void fetchRecords()
  }

  function selectGenre(genre: RecordGenre | null, options?: { broadenIfEmpty?: boolean }) {
    if (options?.broadenIfEmpty && preset.value === 'active') {
      statusesFilter.value = null
    }
    genreFilter.value = genre
    page.value = 1
    syncUrl()
    void fetchRecords()
  }

  function setStatusesFilter(statuses: RecordStatus[] | null) {
    statusesFilter.value = statuses?.length ? [...statuses] : null
    page.value = 1
    syncUrl()
    void fetchRecords()
  }

  function setGradeFilter(grades: RecordGrade[] | null) {
    gradeFilter.value = grades?.length ? [...grades] : null
    page.value = 1
    syncUrl()
    void fetchRecords()
  }

  function setSort(nextSort: StudioSortId) {
    sort.value = nextSort
    page.value = 1
    syncUrl()
    void fetchRecords()
  }

  function setPage(nextPage: number) {
    const clamped = Math.min(Math.max(1, nextPage), totalPages.value)
    if (clamped === page.value) return
    page.value = clamped
    syncUrl()
    void fetchRecords()
  }

  function setLimit(nextLimit: StudioPageSize) {
    if (nextLimit === limit.value) return
    limit.value = nextLimit
    page.value = 1
    syncUrl()
    void fetchRecords()
  }

  function resetFilters() {
    genreFilter.value = null
    gradeFilter.value = null
    search.value = ''
    sort.value = DEFAULT_STUDIO_SORT
    if (preset.value === 'custom') {
      const defaultEntry = getPresetEntry(DEFAULT_STUDIO_PRESET)
      statusesFilter.value = defaultEntry.statuses ? [...defaultEntry.statuses] : null
    }
    page.value = 1
    limit.value = DEFAULT_STUDIO_PAGE_SIZE
    syncUrl()
    void fetchRecords()
  }

  async function createFromLink(link: string, status?: RecordStatus) {
    isCreating.value = true
    try {
      const created = await mutations.createFromLink(link, status)
      if (!created) return null

      if (
        statusesFilter.value?.length &&
        created.status &&
        !statusesFilter.value.includes(created.status)
      ) {
        statusesFilter.value = null
      }
      if (genreFilter.value && created.genre && created.genre !== genreFilter.value) {
        genreFilter.value = null
      }
      page.value = 1
      syncUrl()
      await fetchRecords()
      return created
    } finally {
      isCreating.value = false
    }
  }

  async function updateRecord(id: number, data: RecordUpdateDTO, optimisticBase?: RecordEntity) {
    await mutations.updateRecord(id, data, optimisticBase)
  }

  async function updatePoster(id: number, url: string) {
    await mutations.updatePoster(id, url)
  }

  async function deleteRecord(id: number) {
    await mutations.deleteRecord(id)
  }

  watchDebounced(
    search,
    (value) => {
      if (syncingFromRoute) return
      if (value.trim().length > 0 && preset.value === 'active') {
        statusesFilter.value = null
      }
      page.value = 1
      syncUrl()
      void fetchRecords()
    },
    { debounce: 250 },
  )

  watch(
    () => recordEditor.lastChange,
    (change) => {
      if (!change) return

      if (change.kind === 'updated') {
        const idx = records.value.findIndex((item) => item.id === change.record.id)
        if (idx !== -1) {
          records.value = records.value.map((item) =>
            item.id === change.record.id ? change.record : item,
          )
        }
        return
      }

      const existed = records.value.some((item) => item.id === change.id)
      if (!existed) return
      records.value = records.value.filter((item) => item.id !== change.id)
      total.value = Math.max(0, total.value - 1)
      if (records.value.length === 0 && page.value > 1) {
        page.value -= 1
        syncUrl()
        void fetchRecords()
      }
    },
  )

  watch(
    () => route.query,
    (nextQuery) => {
      if (sameQuery(serializeStudioQuery(currentFilterState()), nextQuery)) return
      syncingFromRoute = true
      const parsed = parseStudioQuery(nextQuery)
      genreFilter.value = parsed.genre
      statusesFilter.value = parsed.statuses
      gradeFilter.value = parsed.grades
      search.value = parsed.search
      sort.value = parsed.sort
      page.value = parsed.page
      limit.value = parsed.limit
      syncingFromRoute = false
      void fetchRecords()
    },
  )

  onMounted(() => {
    void fetchRecords({ initialSkeleton: true })
  })

  return {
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
    updatePoster,
    deleteRecord,
  }
}

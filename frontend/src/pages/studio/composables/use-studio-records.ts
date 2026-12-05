import { useQuery, useQueryCache } from '@pinia/colada'
import { watchDebounced } from '@vueuse/core'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter, type LocationQueryRaw } from 'vue-router'
import { STUDIO_RECORDS_QUERY_KEY } from '@/composables/query-keys'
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

interface StudioRecordsPageData {
  records: RecordEntity[]
  total: number
}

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
  const queryCache = useQueryCache()
  const mutations = useRecordMutations()
  const recordEditor = useRecordEditor()

  const initial = parseStudioQuery(route.query)

  const page = ref(initial.page)
  const limit = ref<StudioPageSize>(initial.limit)
  const genreFilter = ref<RecordGenre | null>(initial.genre)
  const statusesFilter = ref<RecordStatus[] | null>(initial.statuses)
  const gradeFilter = ref<RecordGrade[] | null>(initial.grades)
  const search = ref(initial.search)
  const debouncedSearch = ref(initial.search.trim())
  const sort = ref<StudioSortId>(initial.sort)

  const isCreating = ref(false)
  const error = ref<string | null>(null)

  let syncingFromRoute = false

  const preset = computed(() => detectPreset(statusesFilter.value))

  const queryParams = computed(() => {
    const sortEntry = getSortEntry(sort.value)
    return {
      page: page.value,
      limit: limit.value,
      type: RecordType.WRITTEN,
      orderBy: sortEntry.orderBy,
      direction: sortEntry.direction,
      ...(genreFilter.value ? { genre: genreFilter.value } : {}),
      ...(statusesFilter.value?.length ? { status: statusesFilter.value } : {}),
      ...(gradeFilter.value?.length ? { grade: gradeFilter.value } : {}),
      ...(debouncedSearch.value ? { search: debouncedSearch.value } : {}),
    }
  })

  const { data, asyncStatus, isPending, refetch } = useQuery<StudioRecordsPageData>(() => ({
    key: [STUDIO_RECORDS_QUERY_KEY, queryParams.value],
    placeholderData: (previous) => previous,
    query: async () => {
      error.value = null
      try {
        const result = await unwrap(
          api.records.get({
            query: queryParams.value,
          }),
        )
        return { records: result.records, total: result.total }
      } catch (err) {
        error.value = await parseApiError(err, 'Не удалось загрузить записи')
        throw err
      }
    },
  }))

  const records = computed(() => data.value?.records ?? [])
  const total = computed(() => data.value?.total ?? 0)
  const isLoading = computed(() => isPending.value && !data.value)
  const isFetching = computed(() => asyncStatus.value === 'loading' && !isLoading.value)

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

  async function fetchRecords(_options?: { initialSkeleton?: boolean }) {
    await refetch()
  }

  function selectPreset(nextPreset: StudioPresetId) {
    const entry = getPresetEntry(nextPreset)
    statusesFilter.value = entry.statuses ? [...entry.statuses] : null
    page.value = 1
    syncUrl()
  }

  function selectGenre(genre: RecordGenre | null, options?: { broadenIfEmpty?: boolean }) {
    if (options?.broadenIfEmpty && preset.value === 'active') {
      statusesFilter.value = null
    }
    genreFilter.value = genre
    page.value = 1
    syncUrl()
  }

  function setStatusesFilter(statuses: RecordStatus[] | null) {
    statusesFilter.value = statuses?.length ? [...statuses] : null
    page.value = 1
    syncUrl()
  }

  function setGradeFilter(grades: RecordGrade[] | null) {
    gradeFilter.value = grades?.length ? [...grades] : null
    page.value = 1
    syncUrl()
  }

  function setSort(nextSort: StudioSortId) {
    sort.value = nextSort
    page.value = 1
    syncUrl()
  }

  function setPage(nextPage: number) {
    const clamped = Math.min(Math.max(1, nextPage), totalPages.value)
    if (clamped === page.value) return
    page.value = clamped
    syncUrl()
  }

  function setLimit(nextLimit: StudioPageSize) {
    if (nextLimit === limit.value) return
    limit.value = nextLimit
    page.value = 1
    syncUrl()
  }

  function resetFilters() {
    genreFilter.value = null
    gradeFilter.value = null
    search.value = ''
    debouncedSearch.value = ''
    sort.value = DEFAULT_STUDIO_SORT
    if (preset.value === 'custom') {
      const defaultEntry = getPresetEntry(DEFAULT_STUDIO_PRESET)
      statusesFilter.value = defaultEntry.statuses ? [...defaultEntry.statuses] : null
    }
    page.value = 1
    limit.value = DEFAULT_STUDIO_PAGE_SIZE
    syncUrl()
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
      await refetch()
      return created
    } finally {
      isCreating.value = false
    }
  }

  async function updateRecord(id: number, payload: RecordUpdateDTO, optimisticBase?: RecordEntity) {
    await mutations.updateRecord(id, payload, optimisticBase)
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
      debouncedSearch.value = value.trim()
      syncUrl()
    },
    { debounce: 250 },
  )

  watch(total, (nextTotal) => {
    const maxPage = Math.max(1, Math.ceil(nextTotal / limit.value))
    if (page.value > maxPage) {
      page.value = maxPage
      syncUrl()
    }
  })

  watch(
    () => recordEditor.lastChange,
    (change) => {
      if (!change) return
      const key = [STUDIO_RECORDS_QUERY_KEY, queryParams.value]
      const current = queryCache.getQueryData<StudioRecordsPageData>(key)
      if (!current) return

      if (change.kind === 'updated') {
        if (!current.records.some((item) => item.id === change.record.id)) return
        queryCache.setQueryData<StudioRecordsPageData>(key, {
          ...current,
          records: current.records.map((item) =>
            item.id === change.record.id ? change.record : item,
          ),
        })
        return
      }

      if (!current.records.some((item) => item.id === change.id)) return
      const nextRecords = current.records.filter((item) => item.id !== change.id)
      const nextTotal = Math.max(0, current.total - 1)
      queryCache.setQueryData<StudioRecordsPageData>(key, {
        records: nextRecords,
        total: nextTotal,
      })
      if (nextRecords.length === 0 && page.value > 1) {
        page.value -= 1
        syncUrl()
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
      debouncedSearch.value = parsed.search.trim()
      sort.value = parsed.sort
      page.value = parsed.page
      limit.value = parsed.limit
      syncingFromRoute = false
    },
  )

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

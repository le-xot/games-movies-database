import { computed, onScopeDispose, ref, watch } from 'vue'
import { RecordDirection, RecordOrderBy, RecordType, unwrap } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { parseApiError } from '@/utils/api-error'
import type { PrintItemDto, RecordEntity } from '@/lib/api'
import type { NavItemEntry } from '@/lib/workspaces'
import type { Ref } from 'vue'

export function filterCommands<T extends { name: string; workspaceLabel?: string }>(
  commands: readonly T[],
  query: string,
): T[] {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return [...commands]

  return commands.filter(
    (command) =>
      command.name.toLowerCase().includes(normalized) ||
      (command.workspaceLabel?.toLowerCase().includes(normalized) ?? false),
  )
}

export interface LatestGuard {
  next(): number
  isLatest(token: number): boolean
}

export function createLatestGuard(): LatestGuard {
  let latest = 0

  return {
    next: () => {
      latest += 1
      return latest
    },
    isLatest: (token) => token === latest,
  }
}

export const PALETTE_RECORD_LIMIT = 8
export const PALETTE_RECENT_LIMIT = 6
export const PALETTE_PRINT_LIMIT = 6

const SEARCH_DEBOUNCE_MS = 300

export function useCommandPaletteSearch(options: {
  isOpen: Ref<boolean>
  commands: Ref<NavItemEntry[]>
  debounceMs?: number
  fetchRecords?: (search: string) => Promise<RecordEntity[]>
  fetchPrints?: (search: string) => Promise<PrintItemDto[]>
}) {
  const debounceMs = options.debounceMs ?? SEARCH_DEBOUNCE_MS
  const fetchRecords =
    options.fetchRecords ??
    (async (search: string) => {
      const api = useApi()
      const data = await unwrap(
        api.records.get({
          query: {
            type: RecordType.WRITTEN,
            search,
            orderBy: RecordOrderBy.id,
            direction: RecordDirection.desc,
            limit: search ? PALETTE_RECORD_LIMIT : PALETTE_RECENT_LIMIT,
          },
        }),
      )
      return data.records ?? []
    })

  const fetchPrints =
    options.fetchPrints ??
    (options.fetchRecords
      ? () => Promise.resolve([])
      : async (search: string) => {
          if (!search) return []
          const api = useApi()
          const items = await unwrap(
            api.prints.get({
              query: {
                includeSubfolders: true,
                search,
              },
            }),
          )
          return items.slice(0, PALETTE_PRINT_LIMIT)
        })

  const query = ref('')
  const records = ref<RecordEntity[]>([])
  const prints = ref<PrintItemDto[]>([])
  const isLoading = ref(false)
  const error = ref<string | null>(null)

  const guard = createLatestGuard()
  let lastRequestedQuery: string | null = null
  let debounceTimer: ReturnType<typeof setTimeout> | null = null

  const isSearching = computed(() => query.value.trim().length > 0)
  const commandResults = computed(() => filterCommands(options.commands.value, query.value))

  function clearDebounce() {
    if (debounceTimer === null) return
    clearTimeout(debounceTimer)
    debounceTimer = null
  }

  async function loadResults(search: string) {
    const normalized = search.trim()
    lastRequestedQuery = normalized
    const token = guard.next()
    isLoading.value = true
    error.value = null

    try {
      const [nextRecords, nextPrints] = await Promise.all([
        fetchRecords(normalized),
        fetchPrints(normalized),
      ])

      if (!guard.isLatest(token)) return
      records.value = nextRecords
      prints.value = nextPrints
    } catch (err) {
      if (!guard.isLatest(token)) return
      const message = await parseApiError(err, 'Не удалось выполнить поиск')
      if (!guard.isLatest(token)) return
      records.value = []
      prints.value = []
      error.value = message
      lastRequestedQuery = null
    } finally {
      if (guard.isLatest(token)) isLoading.value = false
    }
  }

  function applySearch(search: string) {
    const normalized = search.trim()
    clearDebounce()
    query.value = normalized
    if (!options.isOpen.value) return
    if (normalized === lastRequestedQuery) return
    void loadResults(normalized)
  }

  function hasExecutedSearch(search: string): boolean {
    const normalized = search.trim()
    return normalized.length > 0 && lastRequestedQuery === normalized
  }

  watch(query, (value) => {
    if (!options.isOpen.value) return
    clearDebounce()

    const normalized = value.trim()
    if (normalized === lastRequestedQuery) return

    debounceTimer = setTimeout(() => {
      debounceTimer = null
      if (!options.isOpen.value) return
      if (normalized === lastRequestedQuery) return
      void loadResults(normalized)
    }, debounceMs)
  })

  watch(
    options.isOpen,
    (open) => {
      clearDebounce()
      if (!open) {
        guard.next()
        isLoading.value = false
        return
      }
      query.value = ''
      void loadResults('')
    },
    { immediate: true },
  )

  onScopeDispose(clearDebounce)

  return {
    query,
    commandResults,
    records,
    prints,
    isLoading,
    error,
    isSearching,
    applySearch,
    hasExecutedSearch,
  }
}

import { useMutation, useQuery, useQueryCache } from '@pinia/colada'
import { useLocalStorage } from '@vueuse/core'
import { computed, ref } from 'vue'
import { toast } from 'vue-sonner'
import { useBadgeSelect } from '@/components/media/badge/composables/use-badge-select'
import {
  RECORDS_QUERY_KEYS,
  STATS_QUERY_KEY,
  STUDIO_RECORDS_QUERY_KEY,
  STUDIO_STEAM_QUERY_KEY,
} from '@/composables/query-keys'
import { RecordGenre, RecordStatus, unwrap } from '@/lib/api'
import { STORAGE_KEYS } from '@/lib/storage-keys'
import { useApi } from '@/stores/use-api'
import { parseApiError } from '@/utils/api-error'
import type { RecordGrade, SteamGameDto } from '@/lib/api'

/** Steam library row shared with the generated API client. */
export type SteamGame = SteamGameDto

interface SelectedGame {
  status: RecordStatus
  grade: RecordGrade | null
}

type FilterKind = 'all' | 'existing' | 'available' | 'hidden'

export function useSteamSync() {
  const api = useApi()
  const badgeSelect = useBadgeSelect()
  const queryCache = useQueryCache()

  const selected = ref<Map<number, SelectedGame>>(new Map())
  const hiddenAppIds = useLocalStorage<number[]>(STORAGE_KEYS.steamHidden, [])
  const importResult = ref<{ created: number; failed: number } | null>(null)
  const filter = ref<FilterKind>('all')

  const {
    data: steamData,
    isLoading: isLoadingSteam,
    refetch: refetchSteamGames,
  } = useQuery({
    key: [STUDIO_STEAM_QUERY_KEY],
    enabled: false,
    placeholderData: (previous) => previous,
    query: () => unwrap(api.steam.games.get()),
  })

  const { mutateAsync: importGames, isLoading: isImporting } = useMutation({
    mutation: (games: Array<{ appId: number; status: RecordStatus; grade?: RecordGrade }>) =>
      unwrap(api.steam.import.post({ games })),
    onSuccess: () => {
      void queryCache.invalidateQueries({ key: [STUDIO_RECORDS_QUERY_KEY] })
      void queryCache.invalidateQueries({ key: [STATS_QUERY_KEY] })
      void queryCache.invalidateQueries({ key: [RECORDS_QUERY_KEYS[RecordGenre.GAME]] })
      void queryCache.invalidateQueries({ key: [STUDIO_STEAM_QUERY_KEY] })
    },
  })

  const steamGames = computed<SteamGame[]>(() => steamData.value?.games ?? [])
  const existingAppIds = computed<Set<string>>(() => new Set(steamData.value?.existingAppIds ?? []))
  const steamLoaded = computed(() => steamData.value !== undefined)

  const statusOptions = badgeSelect.statusOptions
  const gradeOptions = [
    { value: '__none__' as const, label: 'Нет оценки' },
    ...badgeSelect.gradeOptions,
  ]
  const selectedCount = computed(() => selected.value.size)

  function isHidden(appId: number): boolean {
    return hiddenAppIds.value.includes(appId)
  }

  const sortedGames = computed(() => {
    return [...steamGames.value].sort((a, b) => {
      const aExists = existingAppIds.value.has(String(a.appid))
      const bExists = existingAppIds.value.has(String(b.appid))
      if (aExists !== bExists) return aExists ? 1 : -1
      return b.playtime_forever - a.playtime_forever
    })
  })

  const categorizedGames = computed(() => {
    const existing: SteamGame[] = []
    const hidden: SteamGame[] = []
    const available: SteamGame[] = []

    for (const game of sortedGames.value) {
      if (existingAppIds.value.has(String(game.appid))) {
        existing.push(game)
      } else if (isHidden(game.appid)) {
        hidden.push(game)
      } else {
        available.push(game)
      }
    }

    return { existing, hidden, available }
  })

  const filters = computed<{ key: FilterKind; label: string; count: number }[]>(() => [
    { key: 'all', label: 'Все', count: steamGames.value.length },
    {
      key: 'existing',
      label: 'В базе',
      count: categorizedGames.value.existing.length,
    },
    {
      key: 'available',
      label: 'Доступные',
      count: categorizedGames.value.available.length,
    },
    { key: 'hidden', label: 'Скрытые', count: categorizedGames.value.hidden.length },
  ])

  const filteredGames = computed(() => {
    if (filter.value === 'all') return sortedGames.value
    return categorizedGames.value[filter.value]
  })

  async function loadSteamGames() {
    importResult.value = null
    try {
      await refetchSteamGames(true)
      selected.value = new Map()
    } catch (error) {
      console.error('Failed to load Steam games:', error)
      toast.error(await parseApiError(error, 'Ошибка загрузки игр из Steam'))
    }
  }

  function toggleGame(appId: number) {
    if (existingAppIds.value.has(String(appId))) return
    const newSelected = new Map(selected.value)
    if (newSelected.has(appId)) {
      newSelected.delete(appId)
    } else {
      newSelected.set(appId, { status: RecordStatus.DONE, grade: null })
    }
    selected.value = newSelected
  }

  function updateStatus(appId: number, status: RecordStatus) {
    const entry = selected.value.get(appId)
    if (!entry) return
    const newSelected = new Map(selected.value)
    newSelected.set(appId, { ...entry, status })
    selected.value = newSelected
  }

  function updateGrade(appId: number, grade: RecordGrade | '__none__') {
    const entry = selected.value.get(appId)
    if (!entry) return
    const newSelected = new Map(selected.value)
    newSelected.set(appId, {
      ...entry,
      grade: grade === '__none__' ? null : grade,
    })
    selected.value = newSelected
  }

  async function importSelected() {
    if (selected.value.size === 0) return
    const games = [...selected.value.entries()].map(([appId, opts]) => ({
      appId,
      status: opts.status,
      grade: opts.grade ?? undefined,
    }))
    try {
      const data = await importGames(games)
      importResult.value = { created: data.created.length, failed: data.failed.length }
      selected.value = new Map()
      toast.success(
        `Импорт завершён: добавлено ${data.created.length}, ошибок ${data.failed.length}`,
      )
      try {
        await refetchSteamGames(true)
      } catch (refreshError) {
        console.error('Failed to refresh Steam games:', refreshError)
        toast.error(await parseApiError(refreshError, 'Ошибка загрузки игр из Steam'))
      }
    } catch (error) {
      console.error('Failed to import games:', error)
      toast.error(await parseApiError(error, 'Ошибка импорта игр'))
    }
  }

  function formatPlaytime(minutes: number): string {
    if (minutes === 0) return 'Не играл'
    const hours = Math.floor(minutes / 60)
    if (hours === 0) return `${minutes} мин`
    return `${hours} ч`
  }

  function hideGame(appId: number) {
    if (!isHidden(appId)) {
      hiddenAppIds.value = [...hiddenAppIds.value, appId]
    }
  }

  function unhideGame(appId: number) {
    hiddenAppIds.value = hiddenAppIds.value.filter((id) => id !== appId)
  }

  return {
    steamGames,
    existingAppIds,
    selected,
    isLoadingSteam,
    isImporting,
    steamLoaded,
    importResult,
    filter,
    filters,
    filteredGames,
    selectedCount,
    statusOptions,
    gradeOptions,
    isHidden,
    loadSteamGames,
    toggleGame,
    updateStatus,
    updateGrade,
    importSelected,
    formatPlaytime,
    hideGame,
    unhideGame,
  }
}

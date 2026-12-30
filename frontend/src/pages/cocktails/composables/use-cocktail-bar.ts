import { useMutation, useQuery, useQueryCache } from '@pinia/colada'
import { computed, onScopeDispose, ref, watch } from 'vue'
import { COCKTAIL_BAR_KEY } from '@/composables/query-keys'
import { unwrap } from '@/lib/api'
import { STORAGE_KEYS } from '@/lib/storage-keys'
import { useApi } from '@/stores/use-api'
import { useUser } from '@/stores/use-user'
import type { CocktailBar } from '@/pages/cocktails/types'

/** Гостевой набор живёт в браузере: без аккаунта бару негде храниться. */
export const GUEST_BAR_STORAGE_KEY = STORAGE_KEYS.cocktailBar

/** Пауза между последним кликом и `PUT`: за набор из десяти галочек платим одним запросом. */
export const BAR_SAVE_DEBOUNCE_MS = 600

export type CocktailBarMode = 'mine' | 'guest'

export interface CocktailBarApi {
  get: () => Promise<{ data?: CocktailBar | null; error?: unknown; status: number }>
  put: (input: {
    ingredientIds: string[]
  }) => Promise<{ data?: CocktailBar | null; error?: unknown; status: number }>
}

export function parseGuestBar(raw: string | null | undefined): string[] {
  if (!raw) return []

  const ids = new Set<string>()
  for (const part of raw.split(',')) {
    const id = part.trim()
    if (id !== '') ids.add(id)
  }

  return [...ids]
}

export function serializeGuestBar(ids: readonly string[]): string {
  return [...new Set(ids.map((id) => id.trim()).filter((id) => id !== ''))].join(',')
}

export function withToggled(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]
}

function readGuestBar(): string[] {
  try {
    return parseGuestBar(globalThis.localStorage?.getItem(GUEST_BAR_STORAGE_KEY))
  } catch {
    return []
  }
}

function writeGuestBar(ids: readonly string[]) {
  try {
    globalThis.localStorage?.setItem(GUEST_BAR_STORAGE_KEY, serializeGuestBar(ids))
  } catch {
    // Приватный режим или переполненное хранилище — набор останется жить в памяти.
  }
}

function isUnauthorized(error: unknown): boolean {
  return error instanceof Response && error.status === 401
}

/**
 * Состояние бара: свой набор с сервера или гостевой из `localStorage`.
 *
 * Серверное сохранение оптимистичное: локальный набор меняется сразу, `PUT`
 * уходит после паузы, а при отказе набор не откатывается — иначе пользователь
 * теряет только что расставленные галочки. Пока сервер не подтвердил набор,
 * ответ `GET /bar` его не перетирает; следующее изменение снова запустит
 * сохранение.
 */
export function useCocktailBar(barApi: CocktailBarApi = useApi().cocktails.bar) {
  const queryCache = useQueryCache()
  const userStore = useUser()
  const isLoggedIn = computed(() => userStore.isLoggedIn)
  const currentUserId = computed(() => userStore.currentUserId)

  const mode = ref<CocktailBarMode>(isLoggedIn.value ? 'mine' : 'guest')
  /** Режим выбрал пользователь: авто-откат по 401 его больше не отменяет. */
  const isUserModeChosen = ref(false)
  /** 401 на `GET /bar`: cookie протухла, свой бар недоступен до нового входа. */
  const isBarAccessDenied = ref(false)

  const guestIds = ref<string[]>(readGuestBar())
  const mineIds = ref<string[]>([])
  const saveError = ref<string | null>(null)
  const barLoadError = ref<string | null>(null)
  const hasPendingSave = ref(false)
  /** Изменения, которые сервер ещё не подтвердил: серверный набор их не перетирает. */
  const hasUnsavedChanges = ref(false)

  const canUseOwnBar = computed(() => isLoggedIn.value && !isBarAccessDenied.value)

  const {
    data: bar,
    isLoading: isBarLoading,
    error: barError,
    refetch: refetchBar,
  } = useQuery<CocktailBar>({
    key: [COCKTAIL_BAR_KEY],
    query: () => unwrap(barApi.get()),
    // `refetch` игнорирует `enabled`, поэтому все ручные вызовы тоже проверяют
    // авторизацию: гостю `GET /bar` гарантированно отвечает 401.
    enabled: () => isLoggedIn.value,
    gcTime: false,
  })

  const { mutateAsync: saveBar } = useMutation({
    key: [COCKTAIL_BAR_KEY, 'save'],
    mutation: (input: { ingredientIds: string[] }) => unwrap(barApi.put(input)),
  })

  const ingredientIds = computed(() => (mode.value === 'guest' ? guestIds.value : mineIds.value))
  const isSaving = computed(() => hasPendingSave.value)
  /** Скелетон уместен только пока своего бара ещё нет — на рефетче он мигает. */
  const isBarInitialLoading = computed(() => isBarLoading.value && bar.value === undefined)
  const guestImportCount = computed(() =>
    mode.value === 'mine' &&
    canUseOwnBar.value &&
    Boolean(bar.value) &&
    !isBarInitialLoading.value &&
    !barLoadError.value &&
    mineIds.value.length === 0
      ? guestIds.value.length
      : 0,
  )

  let saveTimer: ReturnType<typeof setTimeout> | null = null
  let isSaveInFlight = false
  let flushAfterInFlight = false
  let isDisposed = false
  let editVersion = 0
  let activeSaveToken = 0

  function clearSaveTimer() {
    if (saveTimer === null) return
    clearTimeout(saveTimer)
    saveTimer = null
  }

  // `immediate` обязателен: кэш бара живёт с `gcTime: false`, и при возврате на
  // страницу `bar.value` уже есть, а без немедленного запуска `mineIds` остаётся
  // пустым до ответа рефетча. Клик в этом окне отправил бы бар из одного пункта.
  watch(
    bar,
    (value) => {
      if (!value) return
      barLoadError.value = null
      // Несохранённый набор важнее серверного: иначе `PUT`-ошибка теряет выбор.
      if (hasUnsavedChanges.value) return
      mineIds.value = value.ingredientIds
    },
    { immediate: true },
  )

  /**
   * Полный сброс своего бара при смене пользователя.
   *
   * Кэш живёт с `gcTime: false`, а набор и флаг несохранённых изменений — в
   * замыкании страницы. Если их не обнулить, следующий вошедший в этой же
   * вкладке унаследует чужой набор и отправит его в `PUT`.
   */
  function resetOwnBar() {
    clearSaveTimer()
    activeSaveToken += 1
    editVersion += 1
    isSaveInFlight = false
    flushAfterInFlight = false
    hasPendingSave.value = false
    hasUnsavedChanges.value = false
    saveError.value = null
    barLoadError.value = null
    mineIds.value = []

    // Данные выкидываем, запись в кэше оставляем: компонент уже подписан на неё.
    queryCache.setQueryData<CocktailBar | undefined>([COCKTAIL_BAR_KEY], undefined)
    // `when = 0` дополнительно снимает свежесть: если ответ на `GET /bar`
    // придёт от colada, а не от явного `refetchBar()`, он всё равно сходит в сеть.
    void queryCache.invalidateQueries({ key: [COCKTAIL_BAR_KEY], exact: true }, false)
  }

  watch(currentUserId, (next, previous) => {
    if (next === previous) return

    isBarAccessDenied.value = false
    isUserModeChosen.value = false

    if (!next) {
      // Выход: чужой набор и кэш не должны пережить смену пользователя, иначе
      // следующий вошедший в этой же вкладке отправит их в `PUT`.
      resetOwnBar()
      mode.value = 'guest'
      return
    }

    mode.value = 'mine'
    // На `enabled → true` полагаться нельзя: в кэше может лежать свежая запись
    // прошлого пользователя. Сбрасываем и перезапрашиваем безусловно.
    resetOwnBar()
    void refetchBar()
  })

  watch(barError, (error) => {
    if (!error) return

    if (isUnauthorized(error)) {
      isBarAccessDenied.value = true
      // Автоматический запрос (страница открылась сама) уводит в гостя, но
      // явный выбор «Мой бар» не отменяем — иначе кнопка выглядит сломанной.
      if (!isUserModeChosen.value && mode.value === 'mine') mode.value = 'guest'
      return
    }

    barLoadError.value = 'Не удалось загрузить бар'
  })

  async function flushSave(options?: { immediateAfterInFlight?: boolean }) {
    clearSaveTimer()
    if (!hasPendingSave.value && !hasUnsavedChanges.value) return

    if (!canUseOwnBar.value) {
      hasPendingSave.value = false
      flushAfterInFlight = false
      return
    }

    if (isSaveInFlight) {
      hasPendingSave.value = true
      if (options?.immediateAfterInFlight) flushAfterInFlight = true
      return
    }

    isSaveInFlight = true
    flushAfterInFlight = false
    hasPendingSave.value = true
    const snapshot = [...mineIds.value]
    const requestUserId = currentUserId.value
    const requestVersion = editVersion
    const requestToken = ++activeSaveToken
    const isCurrentSession = () =>
      requestUserId === currentUserId.value && requestToken === activeSaveToken
    let didFail = false

    try {
      const saved = await saveBar({ ingredientIds: snapshot })
      // Пока летел `PUT`, пользователь мог выйти или смениться: чужой ответ не
      // должен ни попасть в кэш, ни вернуть набор в `mineIds`.
      if (!isCurrentSession()) return

      saveError.value = null
      if (editVersion === requestVersion) {
        queryCache.setQueryData([COCKTAIL_BAR_KEY], saved)
        hasPendingSave.value = false
        hasUnsavedChanges.value = false
      }
    } catch {
      didFail = true
      if (!isCurrentSession()) return

      // Локальный набор остаётся как есть: пользователь не должен терять выбор
      // из-за сети. Повторим на следующем изменении или по кнопке «Повторить».
      hasPendingSave.value = false
      flushAfterInFlight = false
      saveError.value = 'Не удалось сохранить бар'
    } finally {
      if (requestToken === activeSaveToken) isSaveInFlight = false

      if (isCurrentSession()) {
        const shouldRetryNewerEdits =
          !didFail &&
          editVersion !== requestVersion &&
          canUseOwnBar.value &&
          hasUnsavedChanges.value

        if (shouldRetryNewerEdits && flushAfterInFlight) {
          void flushSave({ immediateAfterInFlight: true })
        } else if (
          shouldRetryNewerEdits &&
          !isDisposed &&
          saveTimer === null &&
          mode.value === 'mine'
        ) {
          scheduleSave()
        } else if (!isSaveInFlight && saveTimer === null) {
          hasPendingSave.value = false
          flushAfterInFlight = false
        }
      }
    }
  }

  function retrySave() {
    if (!hasUnsavedChanges.value || isSaveInFlight) return
    saveError.value = null
    void flushSave()
  }

  function scheduleSave() {
    if (mode.value !== 'mine' || !canUseOwnBar.value) return
    hasPendingSave.value = true
    clearSaveTimer()
    saveTimer = setTimeout(() => {
      void flushSave()
    }, BAR_SAVE_DEBOUNCE_MS)
  }

  function setAll(ids: readonly string[]) {
    const next = [...new Set(ids)]

    if (mode.value === 'guest') {
      guestIds.value = next
      writeGuestBar(next)
      return
    }

    // В режиме «мой бар» без доступа править нечего: набор живёт на сервере.
    if (!canUseOwnBar.value) return

    // Пока `GET /bar` не ответил, серверный набор неизвестен: `PUT` затёр бы его
    // неполным локальным. После первой правки кэш уже оптимистичный, поэтому
    // проверка не мешает серии кликов.
    if (!bar.value && !hasUnsavedChanges.value) return

    mineIds.value = next
    editVersion += 1
    hasUnsavedChanges.value = true
    queryCache.setQueryData([COCKTAIL_BAR_KEY], { ingredientIds: next })
    scheduleSave()
  }

  function toggle(id: string) {
    setAll(withToggled(ingredientIds.value, id))
  }

  function switchMode(next: CocktailBarMode) {
    if (mode.value === next) return

    isUserModeChosen.value = true
    if (mode.value === 'mine' && (hasPendingSave.value || hasUnsavedChanges.value)) {
      void flushSave({ immediateAfterInFlight: true })
    }
    mode.value = next

    if (next === 'guest') return

    // Гость просто видит «Войдите»: `GET /bar` без cookie бессмыслен.
    if (!canUseOwnBar.value) return

    // Несохранённый набор не перечитываем и не перетираем — пробуем отправить снова.
    if (hasUnsavedChanges.value) {
      if (!isSaveInFlight) scheduleSave()
      return
    }

    if (bar.value) mineIds.value = bar.value.ingredientIds
    void refetchBar()
  }

  function reloadBar() {
    if (!canUseOwnBar.value) return
    barLoadError.value = null
    void refetchBar()
  }

  function importGuestBar() {
    if (guestImportCount.value === 0) return
    setAll(guestIds.value)
  }

  onScopeDispose(() => {
    // Уходя со страницы, не теряем последние галочки: отправляем отложенное
    // или несохранённое изменение сразу, не дожидаясь дебаунса.
    if (hasPendingSave.value || hasUnsavedChanges.value) {
      void flushSave({ immediateAfterInFlight: true })
    }
    clearSaveTimer()
    isDisposed = true
  })

  return {
    mode,
    ingredientIds,
    guestImportCount,
    isSaving,
    saveError,
    barLoadError,
    isLoggedIn,
    canUseOwnBar,
    isBarInitialLoading,
    toggle,
    setAll,
    switchMode,
    reloadBar,
    retrySave,
    importGuestBar,
  }
}

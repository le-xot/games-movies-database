import { defineQuery, useMutation, useQuery, useQueryCache } from '@pinia/colada'
import { storeToRefs } from 'pinia'
import { computed, reactive, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import {
  WORDLE_LEADERBOARD_KEY,
  WORDLE_PRACTICE_KEY,
  WORDLE_STATE_KEY,
  WORDLE_STATS_KEY,
} from '@/composables/query-keys'
import { WordleGameStatus, WordleHistoryStatus, unwrap } from '@/lib/api'
import {
  LETTER_STATE_RANK,
  WORDLE_WORD_LENGTH,
  emptyGuessCells,
  firstEmptyIndex,
  hintLetters,
  lastFilledIndex,
  moveLetterInCells,
  normalizeWordleWord,
  placeLetterInCells,
  toWordleDateKey,
} from '@/pages/wordle/constants/wordle-constants'
import { useApi } from '@/stores/use-api'
import { useUser } from '@/stores/use-user'
import { parseApiError } from '@/utils/api-error'
import type {
  WordleGameStatus as WordleGameStatusValue,
  WordleLeaderboardDTO,
  WordleLetterState,
  WordlePracticeStateDTO,
  WordleStateDTO,
  WordleStatsDTO,
} from '@/lib/api'

export type WordleMode = 'daily' | 'practice'

/**
 * Скелетон нужен только пока данных ещё нет.
 *
 * `isLoading` у colada истинно и на рефетче, а подменять доску скелетоном на
 * каждом возврате на страницу — значит снова терять нажатия: ввод заблокирован,
 * пока показывается заглушка.
 */
export function isInitialStateLoad(loading: boolean, state: unknown): boolean {
  return loading && state === undefined
}

export const useWordle = defineQuery(() => {
  const api = useApi()
  const queryCache = useQueryCache()
  const { isLoggedIn, currentUserId } = storeToRefs(useUser())
  const stateQueryKey = () => [WORDLE_STATE_KEY, currentUserId.value ?? 'guest'] as const
  const statsQueryKey = () => [WORDLE_STATS_KEY, currentUserId.value ?? 'guest'] as const
  const practiceQueryKey = () => [WORDLE_PRACTICE_KEY, currentUserId.value ?? 'guest'] as const

  const isGuest = computed(() => !isLoggedIn.value)
  const mode = ref<WordleMode>(isLoggedIn.value ? 'daily' : 'practice')
  const guessCells = ref(emptyGuessCells(WORDLE_WORD_LENGTH))
  const isShaking = ref(false)
  const feedbackMessage = ref<string | null>(null)
  const practiceStartError = ref<string | null>(null)
  let feedbackTimer: ReturnType<typeof setTimeout> | undefined

  function clearFeedback() {
    if (feedbackTimer) {
      clearTimeout(feedbackTimer)
      feedbackTimer = undefined
    }
    feedbackMessage.value = null
  }

  function showFeedback(message: string) {
    if (feedbackTimer) clearTimeout(feedbackTimer)
    feedbackMessage.value = message
    feedbackTimer = setTimeout(() => {
      feedbackMessage.value = null
    }, 2800)
  }

  watch(isLoggedIn, (loggedIn) => {
    mode.value = loggedIn ? 'daily' : 'practice'
    practiceStartError.value = null
    resetGuessCells()
  })

  const {
    data: state,
    isLoading: isDailyStateLoading,
    error: stateError,
    refetch: refetchState,
  } = useQuery<WordleStateDTO>({
    key: stateQueryKey,
    query: () => unwrap(api.wordle.state.get()),
    enabled: () => isLoggedIn.value,
    gcTime: false,
  })

  const {
    data: stats,
    isLoading: isStatsLoading,
    error: statsError,
    refetch: refetchStats,
  } = useQuery<WordleStatsDTO>({
    key: statsQueryKey,
    query: () => unwrap(api.wordle.stats.get()),
    enabled: () => isLoggedIn.value,
    gcTime: false,
  })

  const {
    data: leaderboard,
    isLoading: isLeaderboardLoading,
    error: leaderboardError,
    refetch: refetchLeaderboard,
  } = useQuery<WordleLeaderboardDTO>({
    key: [WORDLE_LEADERBOARD_KEY],
    query: () => unwrap(api.wordle.leaderboard.get()),
    gcTime: false,
  })

  const { mutateAsync: submitDailyGuess, isLoading: isSubmittingDaily } = useMutation({
    key: [WORDLE_STATE_KEY, 'guess'],
    mutation: (word: string) => unwrap(api.wordle.guess.post({ word })),
    onSuccess: (data) => {
      queryCache.setQueryData(stateQueryKey(), data)
      void queryCache.invalidateQueries({ key: statsQueryKey() }).catch(() => {})
      void queryCache.invalidateQueries({ key: [WORDLE_LEADERBOARD_KEY] }).catch(() => {})
    },
  })

  const {
    data: practiceState,
    isLoading: isPracticeLoading,
    error: practiceError,
    refetch: refetchPractice,
  } = useQuery<WordlePracticeStateDTO | null>({
    key: practiceQueryKey,
    query: () => unwrap(api.wordle.practice.get()),
    enabled: () => mode.value === 'practice',
    gcTime: false,
  })

  const { mutateAsync: startPracticeRound, isLoading: isStartingPractice } = useMutation({
    key: [WORDLE_PRACTICE_KEY, 'start'],
    mutation: () => unwrap(api.wordle.practice.post()),
    onSuccess: (data) => {
      queryCache.setQueryData(practiceQueryKey(), data)
    },
  })

  const { mutateAsync: submitPracticeGuess, isLoading: isSubmittingPractice } = useMutation({
    key: [WORDLE_PRACTICE_KEY, 'guess'],
    mutation: (word: string) => unwrap(api.wordle.practice.guess.post({ word })),
    onSuccess: (data) => {
      queryCache.setQueryData(practiceQueryKey(), data)
    },
  })

  const { mutateAsync: submitPracticeGiveUp, isLoading: isGivingUpPractice } = useMutation({
    key: [WORDLE_PRACTICE_KEY, 'give-up'],
    mutation: () => unwrap(api.wordle.practice['give-up'].post()),
    onSuccess: (data) => {
      queryCache.setQueryData(practiceQueryKey(), data)
    },
  })

  const isPractice = computed(() => mode.value === 'practice')
  const activeState = computed(() => (isPractice.value ? practiceState.value : state.value))

  const status = computed<WordleGameStatusValue>(
    () => activeState.value?.status ?? WordleGameStatus.IN_PROGRESS,
  )
  const isFinished = computed(() => status.value !== WordleGameStatus.IN_PROGRESS)
  const isSubmitting = computed(() =>
    isPractice.value
      ? isSubmittingPractice.value || isGivingUpPractice.value || isStartingPractice.value
      : isSubmittingDaily.value,
  )
  const isStateLoading = computed(() =>
    isInitialStateLoad(
      isPractice.value ? isPracticeLoading.value : isDailyStateLoading.value,
      activeState.value,
    ),
  )
  const isInputLocked = computed(
    () =>
      isSubmitting.value ||
      isFinished.value ||
      isStateLoading.value ||
      !activeState.value ||
      (!isPractice.value && isGuest.value),
  )

  const letterStates = computed<Partial<Record<string, WordleLetterState>>>(() => {
    const result: Partial<Record<string, WordleLetterState>> = {}

    for (const guess of activeState.value?.guesses ?? []) {
      guess.states.forEach((letterState, index) => {
        const rawLetter = guess.word[index]
        if (!rawLetter) return
        const letter = normalizeWordleWord(rawLetter)
        const current = result[letter]
        if (!current || LETTER_STATE_RANK[letterState] > LETTER_STATE_RANK[current]) {
          result[letter] = letterState
        }
      })
    }

    return result
  })

  function shake() {
    isShaking.value = true
    setTimeout(() => {
      isShaking.value = false
    }, 500)
  }

  function normalizeLetter(letter: string): string | null {
    const normalized = normalizeWordleWord(letter)
    return /^[а-я]$/.test(normalized) ? normalized : null
  }

  /** Ставит букву ровно в указанную клетку — бросок с клавиатуры. */
  function placeLetterAt(index: number, letter: string) {
    if (isInputLocked.value) return
    const normalized = normalizeLetter(letter)
    if (!normalized) return
    clearFeedback()
    guessCells.value = placeLetterInCells(guessCells.value, index, normalized)
  }

  /** Набор буквы занимает самую левую пустую клетку. */
  function addLetter(letter: string) {
    const index = firstEmptyIndex(guessCells.value)
    if (index === -1) return
    placeLetterAt(index, letter)
  }

  function moveLetter(from: number, to: number) {
    if (isInputLocked.value) return
    clearFeedback()
    guessCells.value = moveLetterInCells(guessCells.value, from, to)
  }

  /** Backspace стирает самую правую букву. */
  function removeLetter() {
    if (isInputLocked.value) return
    const index = lastFilledIndex(guessCells.value)
    if (index === -1) return
    clearFeedback()
    guessCells.value = placeLetterInCells(guessCells.value, index, null)
  }

  /** Удаляет букву из конкретной клетки — бросок за пределы доски. */
  function removeLetterAt(index: number) {
    if (isInputLocked.value) return
    clearFeedback()
    guessCells.value = placeLetterInCells(guessCells.value, index, null)
  }

  function resetGuessCells() {
    clearFeedback()
    guessCells.value = emptyGuessCells(WORDLE_WORD_LENGTH)
  }

  async function submitCurrentGuess() {
    if (
      isSubmitting.value ||
      isFinished.value ||
      !activeState.value ||
      (!isPractice.value && isGuest.value)
    )
      return
    const word = guessCells.value.map((cell) => cell ?? '').join('')
    if (word.length < WORDLE_WORD_LENGTH) {
      shake()
      const hints = hintLetters(activeState.value?.guesses ?? [], WORDLE_WORD_LENGTH)
      const hasUnfilledHint = guessCells.value.some((cell, i) => cell === null && hints[i] !== null)
      showFeedback(hasUnfilledHint ? 'Серые подсказки тоже нужно ввести' : 'Введи слово из 5 букв')
      return
    }

    if (isPractice.value) {
      try {
        await submitPracticeGuess(word)
        resetGuessCells()
      } catch (error) {
        shake()
        showFeedback(await parseApiError(error, 'Не удалось отправить слово'))
      }
      return
    }

    const wasInProgress = status.value === WordleGameStatus.IN_PROGRESS
    try {
      const result = await submitDailyGuess(word)
      resetGuessCells()
      if (wasInProgress && result && result.status !== WordleGameStatus.IN_PROGRESS) {
        applyOptimisticStats(result)
      }
    } catch (error) {
      shake()
      showFeedback(await parseApiError(error, 'Не удалось отправить слово'))
    }
  }

  /** Старт нового раунда тренировки — работает и как «Ещё слово», и как «Другое слово». */
  async function startNewPracticeRound() {
    practiceStartError.value = null
    try {
      await startPracticeRound()
      resetGuessCells()
    } catch (error) {
      const message = await parseApiError(error, 'Не удалось начать тренировку')
      practiceStartError.value = message
      shake()
      toast.error('Ошибка', {
        description: message,
      })
    }
  }

  /** Сдаться в тренировке: раскрывает слово, сбрасывает серию тренировки. */
  async function giveUpCurrentPractice() {
    if (!isPractice.value || isFinished.value || isSubmitting.value) return
    try {
      await submitPracticeGiveUp()
      resetGuessCells()
    } catch (error) {
      toast.error('Ошибка', {
        description: await parseApiError(error, 'Не удалось раскрыть слово'),
      })
    }
  }

  function setMode(next: WordleMode) {
    if (mode.value === next) return
    mode.value = next
    practiceStartError.value = null
    resetGuessCells()
  }

  /** Мгновенно обновляет статистику завершённой партии до прихода refetch. */
  function applyOptimisticStats(finished: WordleStateDTO) {
    const current = stats.value
    if (!current) return

    const won = finished.status === WordleGameStatus.WON
    const played = current.played + 1
    const wins = current.wins + (won ? 1 : 0)
    const currentStreak = won ? current.currentStreak + 1 : 0
    const distribution = current.distribution.slice()
    if (won && finished.attempts >= 1 && finished.attempts <= distribution.length) {
      distribution[finished.attempts - 1] = (distribution[finished.attempts - 1] ?? 0) + 1
    }
    const weightedTotal = distribution.reduce((sum, count, i) => sum + count * (i + 1), 0)
    const avgAttempts = wins === 0 ? 0 : Math.round((weightedTotal / wins) * 10) / 10

    queryCache.setQueryData(statsQueryKey(), {
      ...current,
      played,
      wins,
      winRate: Math.round((wins / played) * 100),
      avgAttempts,
      currentStreak,
      maxStreak: Math.max(current.maxStreak, currentStreak),
      distribution,
      history: current.history.map((day) =>
        toWordleDateKey(day.date) === toWordleDateKey(finished.date)
          ? {
              ...day,
              status: won ? WordleHistoryStatus.WON : WordleHistoryStatus.LOST,
              attempts: finished.attempts,
            }
          : day,
      ),
    })
  }

  function resetLocalInput() {
    resetGuessCells()
  }

  async function refreshAll() {
    if (!isLoggedIn.value) {
      await Promise.allSettled([refetchLeaderboard()])
      return
    }
    await Promise.allSettled([refetchState(), refetchStats(), refetchLeaderboard()])
  }

  return reactive({
    isGuest,
    state,
    stateError,
    stats,
    isStatsLoading,
    statsError,
    leaderboard,
    isLeaderboardLoading,
    leaderboardError,
    mode,
    setMode,
    isPractice,
    practiceState,
    practiceError,
    practiceStartError,
    isPracticeLoading,
    refetchPractice,
    isStartingPractice,
    isGivingUpPractice,
    startNewPracticeRound,
    giveUpCurrentPractice,
    status,
    isFinished,
    isInputLocked,
    isStateLoading,
    isSubmitting,
    guessCells,
    isShaking,
    feedbackMessage,
    letterStates,
    addLetter,
    placeLetterAt,
    moveLetter,
    removeLetter,
    removeLetterAt,
    submitCurrentGuess,
    resetLocalInput,
    refreshAll,
    refetchState,
    refetchStats,
    refetchLeaderboard,
  })
})

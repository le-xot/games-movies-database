import { computed, onScopeDispose, ref, toRefs, watch } from 'vue'
import { useWordle, type WordleMode } from '@/pages/wordle/composables/use-wordle'

type WordlePracticeAction = 'give-up' | 'next'

export interface PracticeConfirmTarget {
  mode: WordleMode
  isPractice: boolean
  practiceState: { attempts: number; sessionStreak: number } | null | undefined
  isFinished: boolean
  isPracticeLoading: boolean
  isStartingPractice: boolean
  giveUpCurrentPractice: () => Promise<void> | void
  startNewPracticeRound: () => Promise<void> | void
}

export const PRACTICE_CONFIRM_TIMEOUT_MS = 3000

/** Двухшаговое подтверждение для «Сдаться» / «Другое слово», если уже сделаны попытки или есть серия. */
export function usePracticeConfirm(
  wordle: PracticeConfirmTarget = useWordle(),
  confirmTimeoutMs = PRACTICE_CONFIRM_TIMEOUT_MS,
) {
  const { mode, isPractice, practiceState, isFinished, isPracticeLoading, isStartingPractice } =
    toRefs(wordle)

  const pendingAction = ref<WordlePracticeAction | null>(null)
  let confirmTimer: ReturnType<typeof setTimeout> | undefined

  function clearPendingAction() {
    if (confirmTimer) {
      clearTimeout(confirmTimer)
      confirmTimer = undefined
    }
    pendingAction.value = null
  }

  function armConfirm(action: WordlePracticeAction) {
    clearPendingAction()
    pendingAction.value = action
    confirmTimer = setTimeout(() => {
      pendingAction.value = null
    }, confirmTimeoutMs)
  }

  const hasActivePracticeProgress = computed(
    () =>
      !isFinished.value &&
      ((practiceState.value?.attempts ?? 0) > 0 || (practiceState.value?.sessionStreak ?? 0) > 0),
  )

  const canGiveUp = computed(
    () =>
      isPractice.value &&
      !isFinished.value &&
      !isPracticeLoading.value &&
      !isStartingPractice.value &&
      Boolean(practiceState.value),
  )

  function handleGiveUp() {
    if (hasActivePracticeProgress.value && pendingAction.value !== 'give-up') {
      armConfirm('give-up')
      return
    }
    clearPendingAction()
    void wordle.giveUpCurrentPractice()
  }

  function handleNextPractice() {
    if (hasActivePracticeProgress.value && pendingAction.value !== 'next') {
      armConfirm('next')
      return
    }
    clearPendingAction()
    void wordle.startNewPracticeRound()
  }

  watch([mode, () => practiceState.value?.attempts, isFinished], clearPendingAction)
  onScopeDispose(clearPendingAction)

  return {
    pendingAction,
    canGiveUp,
    handleGiveUp,
    handleNextPractice,
  }
}

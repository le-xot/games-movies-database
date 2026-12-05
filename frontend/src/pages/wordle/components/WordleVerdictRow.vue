<script setup lang="ts">
import { ArrowRight, Flag, RotateCcw, Share2 } from '@lucide/vue'
import { storeToRefs } from 'pinia'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { WordleGameStatus } from '@/lib/api'
import { useWordle } from '@/pages/wordle/composables/use-wordle'
import { useWordleShare } from '@/pages/wordle/composables/use-wordle-share'
import { formatAttemptOrdinal } from '@/pages/wordle/constants/wordle-constants'

const wordle = useWordle()
const {
  isGuest,
  isPractice,
  state,
  stats,
  practiceState,
  isFinished,
  isPracticeLoading,
  isStartingPractice,
  isGivingUpPractice,
  feedbackMessage,
} = storeToRefs(wordle)
const { shareResult, isSharing } = useWordleShare()

const pendingAction = ref<'give-up' | 'next' | null>(null)
let confirmTimer: ReturnType<typeof setTimeout> | undefined

function clearPendingAction() {
  if (confirmTimer) {
    clearTimeout(confirmTimer)
    confirmTimer = undefined
  }
  pendingAction.value = null
}

function armConfirm(action: 'give-up' | 'next') {
  clearPendingAction()
  pendingAction.value = action
  confirmTimer = setTimeout(() => {
    pendingAction.value = null
  }, 3000)
}

const hasActivePracticeProgress = computed(
  () =>
    !isFinished.value &&
    ((practiceState.value?.attempts ?? 0) > 0 || (practiceState.value?.sessionStreak ?? 0) > 0),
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

watch([isPractice, () => practiceState.value?.attempts, isFinished], clearPendingAction)
onBeforeUnmount(clearPendingAction)

const dailyAnswer = computed(() => (state.value?.answer ?? '').toUpperCase())
const practiceAnswer = computed(() => (practiceState.value?.answer ?? '').toUpperCase())
const isDailyWon = computed(() => state.value?.status === WordleGameStatus.WON)
const isPracticeWon = computed(() => practiceState.value?.status === WordleGameStatus.WON)

function winCallout(attempts: number): string {
  if (attempts === 1) return 'С первой!'
  if (attempts === 2) return 'Снайпер!'
  if (attempts === 6) return 'На тоненького!'
  return formatAttemptOrdinal(attempts)
}

const dailyVerdictSub = computed(() => {
  const current = state.value
  if (!current) return ''
  if (current.status === WordleGameStatus.WON) {
    const streak = stats.value?.currentStreak ?? 0
    const lead = winCallout(current.attempts)
    return streak > 0 ? `${lead} · серия ${streak}` : lead
  }
  return 'Не угадал · завтра новое слово'
})

const practiceVerdictSub = computed(() => {
  const current = practiceState.value
  if (!current) return ''
  if (current.status === WordleGameStatus.WON) {
    const streak = current.sessionStreak
    return streak > 1
      ? `${formatAttemptOrdinal(current.attempts)} · серия ${streak}`
      : formatAttemptOrdinal(current.attempts)
  }
  return 'Попробуй следующее слово'
})

const canMobileGiveUp = computed(
  () =>
    isPractice.value &&
    !isFinished.value &&
    !isPracticeLoading.value &&
    !isStartingPractice.value &&
    Boolean(practiceState.value),
)
</script>

<template>
  <!-- Постоянный слот фиксированной минимальной высоты: доска не прыгает при появлении ошибок или финала -->
  <div
    class="flex min-h-11 w-full max-w-[var(--wordle-keyboard-width,580px)] items-center justify-center"
    role="status"
    aria-live="polite"
  >
    <!-- 1. Живой inline-фидбек ошибки / подсказки ввода -->
    <p
      v-if="feedbackMessage"
      class="rounded-md bg-white/[0.07] px-3 py-1.5 text-center text-xs font-medium text-foreground"
    >
      {{ feedbackMessage }}
    </p>

    <!-- 2. Финал тренировки -->
    <div
      v-else-if="isPractice && isFinished && practiceState"
      class="flex w-full items-center justify-between gap-3 border-b pb-2.5"
      :class="isPracticeWon ? 'border-[#538d4e]/50' : 'border-white/[0.08]'"
    >
      <div class="flex min-w-0 flex-col gap-0.5">
        <p class="text-sm text-muted-foreground">
          Слово:
          <span
            class="font-mono font-bold tracking-[0.12em]"
            :class="isPracticeWon ? 'text-[#68b062]' : 'text-foreground'"
          >
            {{ practiceAnswer }}
          </span>
        </p>
        <p class="text-xs text-muted-foreground">{{ practiceVerdictSub }}</p>
      </div>
      <Button
        size="sm"
        class="h-9 shrink-0 gap-1.5 bg-foreground px-3.5 text-xs font-semibold text-background hover:bg-foreground/90 sm:h-8"
        :disabled="isStartingPractice"
        @click="wordle.startNewPracticeRound()"
      >
        <RotateCcw class="size-3.5" aria-hidden="true" />
        <span>Ещё слово</span>
        <kbd class="hidden font-mono text-[11px] opacity-60 sm:inline">↵</kbd>
      </Button>
    </div>

    <!-- 3. Финал «Слова дня» -->
    <div
      v-else-if="!isPractice && !isGuest && isFinished && state"
      class="flex w-full items-center justify-between gap-3 border-b pb-2.5"
      :class="isDailyWon ? 'border-[#538d4e]/50' : 'border-white/[0.08]'"
    >
      <div class="flex min-w-0 flex-col gap-0.5">
        <span
          class="font-mono text-sm font-bold tracking-[0.14em]"
          :class="isDailyWon ? 'text-[#68b062]' : 'text-foreground'"
        >
          {{ dailyAnswer }}
        </span>
        <span class="truncate text-xs text-muted-foreground">{{ dailyVerdictSub }}</span>
      </div>

      <div class="flex shrink-0 items-center gap-3">
        <button
          type="button"
          class="hidden cursor-pointer items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground sm:inline-flex"
          @click="wordle.setMode('practice')"
        >
          Тренировка
          <ArrowRight class="size-3.5" aria-hidden="true" />
        </button>
        <Button
          size="sm"
          class="h-9 gap-1.5 bg-foreground px-3.5 text-xs font-semibold text-background hover:bg-foreground/90 sm:h-8"
          :disabled="isSharing"
          @click="shareResult"
        >
          <Share2 class="size-3.5" aria-hidden="true" />
          Поделиться
        </Button>
      </div>
    </div>

    <!-- 4. Мобильные действия тренировки (<sm): здесь вместо тесной шапки -->
    <div
      v-else-if="isPractice && !isFinished"
      class="flex w-full items-center justify-between gap-2 sm:hidden"
    >
      <button
        v-if="canMobileGiveUp"
        type="button"
        aria-label="Сдаться"
        class="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-40"
        :class="
          pendingAction === 'give-up'
            ? 'bg-amber-500/15 text-amber-300'
            : 'text-muted-foreground hover:text-foreground'
        "
        :disabled="isGivingUpPractice"
        @click="handleGiveUp"
      >
        <Flag class="size-3.5" aria-hidden="true" />
        <span>{{ pendingAction === 'give-up' ? 'Точно сдаться?' : 'Сдаться' }}</span>
      </button>
      <span v-else />

      <button
        type="button"
        class="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-40"
        :class="
          pendingAction === 'next'
            ? 'bg-amber-500/15 text-amber-300'
            : 'text-foreground/85 hover:text-foreground'
        "
        :disabled="isStartingPractice || isPracticeLoading"
        @click="handleNextPractice"
      >
        <RotateCcw class="size-3.5" aria-hidden="true" />
        <span>{{ pendingAction === 'next' ? 'Сменить слово?' : 'Другое слово' }}</span>
      </button>
    </div>
  </div>
</template>

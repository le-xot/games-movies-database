<script setup lang="ts">
import { ArrowRight, Flag, RotateCcw, Share2 } from '@lucide/vue'
import { computed, toRefs } from 'vue'
import { Button } from '@/components/ui/button'
import { WordleGameStatus } from '@/lib/api'
import { usePracticeConfirm } from '@/pages/wordle/composables/use-practice-confirm'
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
} = toRefs(wordle)
const { shareResult, isSharing } = useWordleShare()
const { pendingAction, canGiveUp, handleGiveUp, handleNextPractice } = usePracticeConfirm()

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
</script>

<template>
  <!-- Постоянный слот фиксированной минимальной высоты: доска не прыгает при появлении ошибок или финала -->
  <div
    class="relative flex min-h-11 w-full max-w-[var(--wordle-keyboard-width,580px)] items-center justify-center"
  >
    <!-- 1. Финал тренировки (role="status" на блоке сохраняет контракт E2E, живое объявление — на тексте) -->
    <div
      v-if="isPractice && isFinished && practiceState && !feedbackMessage"
      role="status"
      class="flex w-full items-center justify-between gap-3 border-b pb-2.5"
      :class="isPracticeWon ? 'border-[#3f7a3a]/60' : 'border-white/[0.08]'"
    >
      <div aria-live="polite" class="flex min-w-0 flex-col gap-0.5">
        <p class="text-muted-foreground text-sm">
          Слово:
          <span
            class="font-mono font-bold tracking-[0.12em]"
            :class="isPracticeWon ? 'text-[#68b062]' : 'text-foreground'"
          >
            {{ practiceAnswer }}
          </span>
        </p>
        <p class="text-muted-foreground text-xs">{{ practiceVerdictSub }}</p>
      </div>
      <Button
        size="sm"
        class="h-9 shrink-0 gap-1.5 px-3.5 text-xs font-semibold sm:h-8"
        :disabled="isStartingPractice"
        @click="wordle.startNewPracticeRound()"
      >
        <RotateCcw class="size-3.5" aria-hidden="true" />
        <span>Ещё слово</span>
        <kbd class="hidden font-mono text-[0.6875rem] opacity-60 sm:inline">↵</kbd>
      </Button>
    </div>

    <!-- 2. Финал «Слова дня» -->
    <div
      v-else-if="!isPractice && !isGuest && isFinished && state && !feedbackMessage"
      class="flex w-full items-center justify-between gap-2 border-b pb-2.5 sm:gap-3"
      :class="isDailyWon ? 'border-[#3f7a3a]/60' : 'border-white/[0.08]'"
    >
      <div role="status" aria-live="polite" class="flex min-w-0 flex-col gap-0.5">
        <span
          class="font-mono text-sm font-bold tracking-[0.14em]"
          :class="isDailyWon ? 'text-[#68b062]' : 'text-foreground'"
        >
          {{ dailyAnswer }}
        </span>
        <span class="text-muted-foreground truncate text-xs">{{ dailyVerdictSub }}</span>
      </div>

      <div class="flex shrink-0 items-center gap-1.5 sm:gap-3">
        <button
          type="button"
          class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none sm:min-h-8 sm:px-1"
          @click="wordle.setMode('practice')"
        >
          Тренировка
          <ArrowRight class="size-3.5" aria-hidden="true" />
        </button>
        <Button
          size="sm"
          class="h-9 gap-1.5 px-3 text-xs font-semibold sm:h-8 sm:px-3.5"
          :disabled="isSharing"
          @click="shareResult"
        >
          <Share2 class="size-3.5" aria-hidden="true" />
          Поделиться
        </Button>
      </div>
    </div>

    <!-- 3. Мобильные действия тренировки (<sm): остаются в DOM даже при показе подсказки -->
    <div
      v-else-if="isPractice && !isFinished"
      class="flex w-full items-center justify-between gap-2 transition-opacity sm:hidden"
      :class="feedbackMessage ? 'pointer-events-none opacity-0' : ''"
      :aria-hidden="feedbackMessage ? 'true' : undefined"
    >
      <button
        v-if="canGiveUp"
        type="button"
        class="focus-visible:ring-ring inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40"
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
        class="focus-visible:ring-ring inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40"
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

    <!-- 4. Живой inline-фидбек ошибки / подсказки ввода поверх слота без размонтирования кнопок -->
    <p
      v-if="feedbackMessage"
      role="status"
      aria-live="polite"
      class="text-foreground pointer-events-none absolute inset-x-0 flex justify-center"
    >
      <span class="rounded-md bg-white/[0.08] px-3 py-1.5 text-center text-xs font-medium">
        {{ feedbackMessage }}
      </span>
    </p>
  </div>
</template>

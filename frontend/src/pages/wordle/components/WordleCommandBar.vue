<script setup lang="ts">
import { Flag, Flame, Lock, RotateCcw } from '@lucide/vue'
import { computed, onBeforeUnmount, ref, toRefs, watch } from 'vue'
import { WordleGameStatus } from '@/lib/api'
import WordleNotificationPopover from '@/pages/wordle/components/WordleNotificationPopover.vue'
import WordleRulesDialog from '@/pages/wordle/components/WordleRulesDialog.vue'
import { useWordle } from '@/pages/wordle/composables/use-wordle'
import { formatWordleDateLong } from '@/pages/wordle/constants/wordle-constants'
import type { WordleMode } from '@/pages/wordle/composables/use-wordle'

defineProps<{
  countdown: string
  miniApp?: boolean
}>()

const wordle = useWordle()
const {
  isGuest,
  isPractice,
  mode,
  state,
  practiceState,
  isFinished,
  isPracticeLoading,
  isStartingPractice,
  isGivingUpPractice,
} = toRefs(wordle)

// Двухшаговое подтверждение для «Сдаться» / «Другое слово», если уже сделаны попытки или есть серия.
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

watch([mode, () => practiceState.value?.attempts, isFinished], clearPendingAction)
onBeforeUnmount(clearPendingAction)

const dailyBadge = computed(() => {
  const current = state.value
  if (!current || current.status === WordleGameStatus.IN_PROGRESS) return null
  return current.status === WordleGameStatus.WON
    ? `${current.attempts}/${current.maxAttempts}`
    : `×/${current.maxAttempts}`
})

const practiceStreak = computed(() => practiceState.value?.sessionStreak ?? 0)
const dateLabel = computed(() => (state.value?.date ? formatWordleDateLong(state.value.date) : ''))
const canGiveUp = computed(
  () =>
    isPractice.value &&
    !isFinished.value &&
    !isPracticeLoading.value &&
    !isStartingPractice.value &&
    Boolean(practiceState.value),
)

function selectMode(next: WordleMode) {
  wordle.setMode(next)
}
</script>

<template>
  <header
    class="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-white/[0.08]"
    :class="miniApp ? 'px-1' : 'px-3 sm:px-5'"
  >
    <div role="tablist" aria-label="Режим игры" class="flex h-full items-center gap-4 sm:gap-5">
      <button
        type="button"
        role="tab"
        :aria-selected="mode === 'daily'"
        class="focus-visible:ring-ring relative flex h-full cursor-pointer items-center gap-1.5 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none"
        :class="
          mode === 'daily'
            ? 'text-foreground font-semibold'
            : 'text-muted-foreground hover:text-foreground/80 font-medium'
        "
        @click="selectMode('daily')"
      >
        <span>Слово дня</span>
        <Lock v-if="isGuest" class="text-muted-foreground size-3" aria-label="Требуется вход" />
        <span
          v-else-if="dailyBadge"
          class="font-mono text-xs font-semibold tabular-nums"
          :class="
            state?.status === WordleGameStatus.WON ? 'text-[#68b062]' : 'text-muted-foreground'
          "
        >
          {{ dailyBadge }}
        </span>
        <span v-if="mode === 'daily'" class="absolute inset-x-0 -bottom-px h-0.5 bg-[#538d4e]" />
      </button>

      <button
        type="button"
        role="tab"
        :aria-selected="mode === 'practice'"
        class="focus-visible:ring-ring relative flex h-full cursor-pointer items-center gap-1.5 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none"
        :class="
          mode === 'practice'
            ? 'text-foreground font-semibold'
            : 'text-muted-foreground hover:text-foreground/80 font-medium'
        "
        @click="selectMode('practice')"
      >
        <span>Тренировка</span>
        <span
          v-if="practiceStreak > 0"
          title="Серия побед в тренировке"
          class="inline-flex items-center gap-0.5 font-mono text-xs font-semibold text-[#68b062] tabular-nums"
        >
          <Flame class="size-3" aria-hidden="true" />
          <span class="sr-only">Серия: </span>{{ practiceStreak }}
        </span>
        <span v-if="mode === 'practice'" class="absolute inset-x-0 -bottom-px h-0.5 bg-[#538d4e]" />
      </button>
    </div>

    <div class="flex shrink-0 items-center gap-2 sm:gap-3.5">
      <!-- Действия тренировки в шапке только на sm+ (на мобилке они вынесены в слот над доской, чтобы ничего не резалось) -->
      <template v-if="isPractice">
        <div class="hidden items-center gap-3 text-xs sm:flex">
          <button
            v-if="canGiveUp"
            type="button"
            aria-label="Сдаться"
            class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2 font-medium transition-colors disabled:pointer-events-none disabled:opacity-40"
            :class="
              pendingAction === 'give-up'
                ? 'bg-amber-500/15 text-amber-300'
                : 'text-muted-foreground hover:text-foreground hover:bg-white/[0.06]'
            "
            :disabled="isGivingUpPractice"
            @click="handleGiveUp"
          >
            <Flag class="size-3.5" aria-hidden="true" />
            <span>{{ pendingAction === 'give-up' ? 'Точно сдаться?' : 'Сдаться' }}</span>
          </button>
          <button
            type="button"
            class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2 font-medium transition-colors disabled:pointer-events-none disabled:opacity-40"
            :class="
              pendingAction === 'next'
                ? 'bg-amber-500/15 text-amber-300'
                : 'text-foreground/85 hover:text-foreground hover:bg-white/[0.06]'
            "
            :disabled="isStartingPractice || isPracticeLoading"
            @click="handleNextPractice"
          >
            <RotateCcw class="size-3.5" aria-hidden="true" />
            <span>
              {{
                pendingAction === 'next'
                  ? 'Сменить слово?'
                  : isFinished
                    ? 'Ещё слово'
                    : 'Другое слово'
              }}
            </span>
          </button>
        </div>
        <span class="hidden h-3.5 w-px bg-white/[0.08] sm:block" aria-hidden="true" />
      </template>

      <template v-else-if="!isGuest && countdown">
        <div class="text-muted-foreground hidden items-baseline gap-2 text-xs sm:flex">
          <span v-if="dateLabel" class="hidden md:inline">{{ dateLabel }} ·</span>
          <span>Новое слово</span>
          <span class="text-foreground/85 font-mono font-medium tabular-nums">{{ countdown }}</span>
        </div>
        <span class="hidden h-3.5 w-px bg-white/[0.08] sm:block" aria-hidden="true" />
      </template>

      <div class="flex items-center gap-0.5">
        <WordleRulesDialog />
        <WordleNotificationPopover v-if="!isGuest" />
      </div>
    </div>
  </header>
</template>

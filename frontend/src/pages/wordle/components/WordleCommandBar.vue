<script setup lang="ts">
import { Flag, Flame, Lock, RotateCcw } from '@lucide/vue'
import { computed, nextTick, ref, toRefs } from 'vue'
import { WordleGameStatus } from '@/lib/api'
import WordleNotificationPopover from '@/pages/wordle/components/WordleNotificationPopover.vue'
import WordleRulesDialog from '@/pages/wordle/components/WordleRulesDialog.vue'
import { usePracticeConfirm } from '@/pages/wordle/composables/use-practice-confirm'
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

const { pendingAction, canGiveUp, handleGiveUp, handleNextPractice } = usePracticeConfirm()

const dailyTabRef = ref<HTMLButtonElement | null>(null)
const practiceTabRef = ref<HTMLButtonElement | null>(null)

const dailyBadge = computed(() => {
  const current = state.value
  if (!current || current.status === WordleGameStatus.IN_PROGRESS) return null
  return current.status === WordleGameStatus.WON
    ? `${current.attempts}/${current.maxAttempts}`
    : `×/${current.maxAttempts}`
})

const practiceStreak = computed(() => practiceState.value?.sessionStreak ?? 0)
const dateLabel = computed(() => (state.value?.date ? formatWordleDateLong(state.value.date) : ''))

function selectMode(next: WordleMode) {
  wordle.setMode(next)
}

function onModeTabKeydown(event: KeyboardEvent) {
  let target: WordleMode | null = null
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    target = mode.value === 'daily' ? 'practice' : 'daily'
  } else if (event.key === 'Home') {
    target = 'daily'
  } else if (event.key === 'End') {
    target = 'practice'
  }
  if (!target) return
  event.preventDefault()
  selectMode(target)
  void nextTick(() => {
    const el = target === 'daily' ? dailyTabRef.value : practiceTabRef.value
    el?.focus()
  })
}
</script>

<template>
  <header
    class="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-white/[0.08]"
    :class="miniApp ? 'px-1' : 'px-3 sm:px-5'"
  >
    <div
      role="tablist"
      aria-label="Режим игры"
      class="flex h-full items-center gap-4 sm:gap-5"
      @keydown="onModeTabKeydown"
    >
      <button
        id="wordle-mode-tab-daily"
        ref="dailyTabRef"
        type="button"
        role="tab"
        aria-controls="wordle-mode-panel"
        :aria-selected="mode === 'daily'"
        :tabindex="mode === 'daily' ? 0 : -1"
        class="focus-visible:ring-ring relative flex h-full cursor-pointer items-center gap-1.5 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none"
        :class="
          mode === 'daily'
            ? 'text-foreground font-semibold'
            : 'text-muted-foreground hover:text-foreground/80 font-medium'
        "
        @click="selectMode('daily')"
      >
        <span>Слово дня</span>
        <Lock
          v-if="isGuest"
          class="text-muted-foreground size-3"
          role="img"
          aria-label="Требуется вход"
        />
        <span
          v-else-if="dailyBadge"
          class="font-mono text-xs font-semibold tabular-nums"
          :class="
            state?.status === WordleGameStatus.WON ? 'text-[#68b062]' : 'text-muted-foreground'
          "
        >
          {{ dailyBadge }}
        </span>
        <span v-if="mode === 'daily'" class="absolute inset-x-0 -bottom-px h-0.5 bg-violet-400" />
      </button>

      <button
        id="wordle-mode-tab-practice"
        ref="practiceTabRef"
        type="button"
        role="tab"
        aria-controls="wordle-mode-panel"
        :aria-selected="mode === 'practice'"
        :tabindex="mode === 'practice' ? 0 : -1"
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
        <span
          v-if="mode === 'practice'"
          class="absolute inset-x-0 -bottom-px h-0.5 bg-violet-400"
        />
      </button>
    </div>

    <div class="flex shrink-0 items-center gap-2 sm:gap-3.5">
      <!-- Действия тренировки в шапке только на sm+ (на мобилке они вынесены в слот над доской, чтобы ничего не резалось) -->
      <template v-if="isPractice">
        <div class="hidden items-center gap-3 text-xs sm:flex">
          <button
            v-if="canGiveUp"
            type="button"
            class="focus-visible:ring-ring inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2 font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40"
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
            class="focus-visible:ring-ring inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2 font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40"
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

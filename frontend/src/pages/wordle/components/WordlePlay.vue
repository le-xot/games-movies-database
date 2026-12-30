<script setup lang="ts">
import { ArrowRight, ChevronUp, Clock, LogIn } from '@lucide/vue'
import { useMediaQuery } from '@vueuse/core'
import { computed, onBeforeUnmount, onMounted, ref, toRefs, watch } from 'vue'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import WordleBoard from '@/pages/wordle/components/WordleBoard.vue'
import WordleCommandBar from '@/pages/wordle/components/WordleCommandBar.vue'
import WordleDragGhost from '@/pages/wordle/components/WordleDragGhost.vue'
import WordleKeyboard from '@/pages/wordle/components/WordleKeyboard.vue'
import WordleRail from '@/pages/wordle/components/WordleRail.vue'
import WordleVerdictRow from '@/pages/wordle/components/WordleVerdictRow.vue'
import { useWordle } from '@/pages/wordle/composables/use-wordle'
import { useWordleKeyboard } from '@/pages/wordle/composables/use-wordle-keyboard'
import {
  WORDLE_MAX_ATTEMPTS,
  WORDLE_WORD_LENGTH,
  computeDailySummary,
} from '@/pages/wordle/constants/wordle-constants'
import { useLoginDialog } from '@/stores/use-login-dialog'
import type { WordleRailTab } from '@/pages/wordle/constants/wordle-constants'

const props = withDefaults(
  defineProps<{
    miniApp?: boolean
  }>(),
  { miniApp: false },
)

const wordle = useWordle()
const {
  isGuest,
  isPractice,
  state,
  stateError,
  stats,
  leaderboard,
  practiceState,
  practiceError,
  practiceStartError,
  isPracticeLoading,
  isStartingPractice,
  guessCells,
  isShaking,
  letterStates,
  isInputLocked,
  isFinished,
  isStateLoading,
} = toRefs(wordle)

const loginDialog = useLoginDialog()
const isDesktopRail = useMediaQuery('(min-width: 1024px)')

const railTab = ref<WordleRailTab>('today')
const isMobileSheetOpen = ref(false)
const nextWordAt = ref<number | null>(null)
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined

watch(
  () => state.value?.msUntilNextWord,
  (ms) => {
    if (typeof ms === 'number') {
      now.value = Date.now()
      nextWordAt.value = now.value + ms
    }
  },
  { immediate: true },
)

watch(
  () => state.value?.date,
  (date, previous) => {
    if (previous && date && date !== previous) {
      wordle.resetLocalInput()
    }
  },
)

// Автостарт тренировки только когда раунда точно нет (`null`), не пока запрос ещё грузится (`undefined`).
watch(
  [isPractice, practiceState, practiceError, practiceStartError, isPracticeLoading],
  () => {
    if (!isPractice.value || practiceError.value || practiceStartError.value) return
    if (practiceState.value === null && !isPracticeLoading.value && !isStartingPractice.value) {
      void wordle.startNewPracticeRound()
    }
  },
  { immediate: true },
)

const shouldTickCountdown = computed(
  () => !isGuest.value && !isPractice.value && nextWordAt.value !== null,
)

function stopCountdownTimer() {
  if (timer) {
    clearInterval(timer)
    timer = undefined
  }
}

function tickCountdown() {
  now.value = Date.now()
  if (nextWordAt.value !== null && nextWordAt.value <= now.value) {
    nextWordAt.value = now.value + 60_000
    wordle.resetLocalInput()
    void wordle.refreshAll()
  }
}

watch(
  shouldTickCountdown,
  (active) => {
    stopCountdownTimer()
    if (!active) return
    tickCountdown()
    timer = setInterval(tickCountdown, 1000)
  },
  { immediate: true },
)

onMounted(() => {
  if (state.value) void wordle.refreshAll()
})

onBeforeUnmount(stopCountdownTimer)

const isGuestDailyLocked = computed(() => isGuest.value && !isPractice.value)

useWordleKeyboard({
  onLetter: (letter) => {
    if (isMobileSheetOpen.value || isGuestDailyLocked.value) return
    wordle.addLetter(letter)
  },
  onEnter: () => {
    if (isMobileSheetOpen.value || isGuestDailyLocked.value) return
    if (isPractice.value && isFinished.value && !isStartingPractice.value) {
      void wordle.startNewPracticeRound()
      return
    }
    void wordle.submitCurrentGuess()
  },
  onBackspace: () => {
    if (isMobileSheetOpen.value || isGuestDailyLocked.value) return
    wordle.removeLetter()
  },
})

const countdown = computed(() => {
  if (nextWordAt.value === null) return ''
  const remainingMs = Math.max(nextWordAt.value - now.value, 0)
  const totalSeconds = Math.floor(remainingMs / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':')
})

const activeGuesses = computed(() =>
  isPractice.value ? (practiceState.value?.guesses ?? []) : (state.value?.guesses ?? []),
)

const dailySummary = computed(() => computeDailySummary(leaderboard.value?.today?.entries ?? []))
const todayCount = computed(() => dailySummary.value.total)

function openSheet(tab: WordleRailTab) {
  railTab.value = tab
  isMobileSheetOpen.value = true
}
</script>

<template>
  <div
    class="wordle-play flex flex-col overflow-hidden"
    :class="props.miniApp ? 'min-h-0 flex-1' : 'h-[calc(100dvh-3rem-1px)]'"
    :data-wordle-practice="isPractice ? '' : undefined"
  >
    <h1 class="sr-only">Вордли — слово дня</h1>

    <div
      class="flex min-h-0 flex-1 flex-col"
      :class="
        props.miniApp
          ? ''
          : 'lg:grid lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]'
      "
    >
      <!-- ЛЕВАЯ КОЛОНКА: командная полоса привязана строго к игровой сцене -->
      <div class="flex min-h-0 flex-1 flex-col">
        <WordleCommandBar :countdown="countdown" :mini-app="props.miniApp" />

        <section
          id="wordle-mode-panel"
          role="tabpanel"
          :aria-labelledby="isPractice ? 'wordle-mode-tab-practice' : 'wordle-mode-tab-daily'"
          class="flex min-h-0 flex-1 flex-col items-center justify-between gap-2.5 pt-2 sm:py-4"
          :class="
            props.miniApp
              ? 'px-0 pb-1'
              : 'px-1.5 pb-[max(8px,env(safe-area-inset-bottom))] sm:px-4 lg:justify-center lg:gap-4'
          "
        >
          <WordleVerdictRow v-if="!isGuestDailyLocked" />

          <!-- Гость переключился на «Слово дня»: живой контекст из сегодняшней таблицы -->
          <div
            v-if="isGuestDailyLocked"
            class="flex flex-1 flex-col items-center justify-center gap-5 px-4 text-center"
          >
            <div class="flex max-w-sm flex-col gap-2">
              <h2 class="text-foreground text-xl font-semibold tracking-tight">Слово дня</h2>
              <p
                v-if="dailySummary.total > 0"
                class="text-muted-foreground text-sm leading-relaxed"
              >
                Сегодня уже сыграли
                <strong class="text-foreground font-mono font-semibold tabular-nums">
                  {{ dailySummary.total }}
                </strong>
                чел. ·
                <strong
                  class="font-mono font-semibold tabular-nums"
                  :class="dailySummary.winRate > 0 ? 'text-[#68b062]' : 'text-muted-foreground'"
                >
                  {{ dailySummary.winRate }}%
                </strong>
                угадали. Войди, чтобы тоже попасть в таблицу и копить серию.
              </p>
              <p v-else class="text-muted-foreground text-sm leading-relaxed">
                Войди в аккаунт, чтобы угадать общее слово дня первым, собирать серию и попадать в
                таблицу лидеров.
              </p>
            </div>
            <div class="flex flex-wrap items-center justify-center gap-3">
              <Button class="gap-2" @click="loginDialog.open()">
                <LogIn class="size-4" aria-hidden="true" />
                Войти и сыграть
              </Button>
              <Button variant="ghost" class="gap-1.5" @click="wordle.setMode('practice')">
                К тренировке
                <ArrowRight class="size-4" aria-hidden="true" />
              </Button>
            </div>
          </div>

          <!-- Ошибка загрузки слова дня -->
          <div
            v-else-if="!isPractice && stateError && !state"
            class="flex flex-1 items-center justify-center"
          >
            <ErrorRetry
              variant="block"
              message="Не удалось загрузить игру"
              @retry="wordle.refetchState()"
            />
          </div>

          <!-- Ошибка загрузки тренировки -->
          <div
            v-else-if="isPractice && practiceError && !practiceState"
            class="flex flex-1 items-center justify-center"
          >
            <ErrorRetry
              variant="block"
              message="Не удалось загрузить тренировку"
              @retry="wordle.refetchPractice()"
            />
          </div>

          <!-- Ошибка старта нового раунда тренировки -->
          <div
            v-else-if="isPractice && !practiceState && practiceStartError"
            class="flex flex-1 items-center justify-center"
          >
            <ErrorRetry
              variant="block"
              message="Не удалось начать тренировку"
              @retry="wordle.startNewPracticeRound()"
            />
          </div>

          <!-- 100% сохранённый игровой блок: WordleBoard + WordleKeyboard -->
          <template v-else>
            <div class="flex flex-1 items-center justify-center lg:flex-none">
              <Skeleton
                v-if="isStateLoading && !isPractice"
                class="h-[calc(var(--wordle-tile)_*_6_+_var(--wordle-gap)_*_5)] w-[calc(var(--wordle-tile)_*_5_+_var(--wordle-gap)_*_4)] rounded-md sm:h-[calc(var(--wordle-tile-sm)_*_6_+_var(--wordle-gap)_*_5)] sm:w-[calc(var(--wordle-tile-sm)_*_5_+_var(--wordle-gap)_*_4)]"
              />
              <WordleBoard
                v-else
                :guesses="activeGuesses"
                :cells="guessCells"
                :word-length="WORDLE_WORD_LENGTH"
                :max-attempts="WORDLE_MAX_ATTEMPTS"
                :shaking="isShaking"
                :disabled="isInputLocked"
              />
            </div>

            <WordleKeyboard
              :letter-states="letterStates"
              :disabled="isInputLocked"
              @letter="wordle.addLetter"
              @enter="wordle.submitCurrentGuess()"
              @backspace="wordle.removeLetter"
            />
          </template>

          <!-- Нижняя панель на мобилке / планшете / Mini App (тач-цели >= 44px) -->
          <div
            class="text-muted-foreground flex w-full max-w-[var(--wordle-keyboard-width,580px)] items-center justify-between border-t border-white/[0.08] text-xs"
            :class="props.miniApp ? '' : 'lg:hidden'"
          >
            <div class="flex items-center gap-1">
              <button
                type="button"
                class="hover:text-foreground focus-visible:ring-ring inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-md px-2 transition-colors focus-visible:ring-2 focus-visible:outline-none"
                @click="openSheet('today')"
              >
                <ChevronUp class="text-muted-foreground size-3.5" aria-hidden="true" />
                <span>Сегодня</span>
                <strong class="text-foreground font-mono font-semibold tabular-nums">
                  {{ todayCount }}
                </strong>
              </button>

              <button
                v-if="!isGuest"
                type="button"
                class="hover:text-foreground focus-visible:ring-ring inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-md px-2 transition-colors focus-visible:ring-2 focus-visible:outline-none"
                @click="openSheet('stats')"
              >
                <span>Статистика</span>
                <strong
                  v-if="stats?.rank"
                  class="text-foreground font-mono font-semibold tabular-nums"
                >
                  №{{ stats.rank }}
                </strong>
              </button>

              <button
                type="button"
                class="hover:text-foreground focus-visible:ring-ring inline-flex min-h-11 cursor-pointer items-center rounded-md px-2 transition-colors focus-visible:ring-2 focus-visible:outline-none"
                @click="openSheet('leaders')"
              >
                Лидеры
              </button>
            </div>

            <span
              v-if="!isPractice && !isGuest && countdown"
              aria-label="До нового слова"
              class="text-muted-foreground inline-flex items-center gap-1 pr-1 font-mono text-xs tabular-nums sm:hidden"
            >
              <Clock class="size-3" aria-hidden="true" />
              {{ countdown }}
            </span>
          </div>
        </section>
      </div>

      <!-- ПРАВАЯ КОЛОНКА НА ДЕСКТОПЕ: начинается вровень от AppTopBar -->
      <aside v-if="!props.miniApp && isDesktopRail" aria-label="Сводка Вордли" class="min-h-0">
        <WordleRail v-model="railTab" preview-mode="popover" />
      </aside>
    </div>

    <!-- НИЖНЯЯ ШТОРКА ДЛЯ МОБИЛКИ И MINI APP -->
    <Sheet v-model:open="isMobileSheetOpen">
      <SheetContent
        side="bottom"
        class="bg-background rounded-t-2xl border-white/[0.1] p-0 pb-[calc(12px+env(safe-area-inset-bottom))]"
      >
        <SheetHeader class="sr-only">
          <SheetTitle>Статистика и лидеры Вордли</SheetTitle>
        </SheetHeader>
        <WordleRail v-model="railTab" preview-mode="inline" in-sheet />
      </SheetContent>
    </Sheet>

    <WordleDragGhost />
  </div>
</template>

<style scoped>
.wordle-play {
  --wordle-gap: clamp(4px, 0.55dvh, 6px);
  --wordle-tile: clamp(32px, calc((100dvh - 275px) / 9.2), 52px);
  --wordle-tile-sm: clamp(40px, calc((100dvh - 250px) / 9.4), 68px);
  --wordle-letter: clamp(16px, calc(var(--wordle-tile) * 0.46), 24px);
  --wordle-letter-sm: clamp(20px, calc(var(--wordle-tile-sm) * 0.46), 32px);
  --wordle-key: clamp(44px, calc((100dvh - 255px) / 10.2), 50px);
  --wordle-key-text: clamp(13px, calc(var(--wordle-key) * 0.3), 15px);
  --wordle-key-icon: clamp(17px, calc(var(--wordle-key) * 0.42), 20px);
  --wordle-keyboard-width: 580px;
}

@media (min-width: 640px) {
  .wordle-play {
    --wordle-key: clamp(44px, calc((100dvh - 250px) / 11.0), 62px);
    --wordle-key-text: clamp(13px, calc(var(--wordle-key) * 0.28), 17px);
    --wordle-key-icon: clamp(18px, calc(var(--wordle-key) * 0.38), 24px);
  }
}
</style>

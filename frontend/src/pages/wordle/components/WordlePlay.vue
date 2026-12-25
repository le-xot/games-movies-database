<script setup lang="ts">
import { ArrowRight, ChevronUp, LogIn } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref, toRefs, watch } from 'vue'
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

const railTab = ref<WordleRailTab>('today')
const isMobileSheetOpen = ref(false)
const timeLeft = ref<number | null>(null)
let timer: ReturnType<typeof setInterval> | undefined

watch(
  () => state.value?.msUntilNextWord,
  (ms) => {
    if (typeof ms === 'number') timeLeft.value = ms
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
  [isPractice, practiceState, practiceError, isPracticeLoading],
  () => {
    if (!isPractice.value || practiceError.value) return
    if (practiceState.value === null && !isPracticeLoading.value && !isStartingPractice.value) {
      void wordle.startNewPracticeRound()
    }
  },
  { immediate: true },
)

onMounted(() => {
  if (state.value) void wordle.refreshAll()

  timer = setInterval(() => {
    if (timeLeft.value === null || timeLeft.value <= 0) return

    timeLeft.value -= 1000
    if (timeLeft.value <= 0) {
      timeLeft.value = 60_000
      wordle.resetLocalInput()
      void wordle.refreshAll()
    }
  }, 1000)
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})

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
  if (timeLeft.value === null) return ''
  const totalSeconds = Math.floor(timeLeft.value / 1000)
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
    :class="
      props.miniApp
        ? 'h-[calc(var(--tg-viewport-stable-height,100dvh)-16px)]'
        : 'h-[calc(100dvh-49px)]'
    "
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
          class="flex min-h-0 flex-1 flex-col items-center justify-between gap-2.5 pt-2 sm:py-4"
          :class="
            props.miniApp
              ? 'px-0 pb-1'
              : 'px-3 pb-[max(8px,env(safe-area-inset-bottom))] sm:px-6 lg:justify-center lg:gap-4'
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
                <strong class="font-mono font-semibold text-[#68b062] tabular-nums">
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
              <Button
                class="bg-foreground text-background hover:bg-foreground/90 gap-2"
                @click="loginDialog.open()"
              >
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
            class="flex flex-1 flex-col items-center justify-center gap-3"
          >
            <p class="text-muted-foreground text-sm">Не удалось загрузить игру</p>
            <Button variant="secondary" @click="wordle.refetchState()">Повторить</Button>
          </div>

          <!-- Ошибка загрузки тренировки -->
          <div
            v-else-if="isPractice && practiceError"
            class="flex flex-1 flex-col items-center justify-center gap-3"
          >
            <p class="text-muted-foreground text-sm">Не удалось загрузить тренировку</p>
            <Button variant="secondary" @click="wordle.refetchPractice()">Повторить</Button>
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
                class="hover:text-foreground inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-md px-2 transition-colors"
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
                class="hover:text-foreground inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-md px-2 transition-colors"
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
                class="hover:text-foreground inline-flex min-h-11 cursor-pointer items-center rounded-md px-2 transition-colors"
                @click="openSheet('leaders')"
              >
                Лидеры
              </button>
            </div>

            <span
              v-if="!isGuest && countdown"
              class="text-muted-foreground pr-1 font-mono text-xs tabular-nums sm:hidden"
            >
              {{ countdown }}
            </span>
          </div>
        </section>
      </div>

      <!-- ПРАВАЯ КОЛОНКА НА ДЕСКТОПЕ: начинается вровень от AppTopBar -->
      <aside v-if="!props.miniApp" aria-label="Сводка Вордли" class="hidden min-h-0 lg:block">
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
  --wordle-tile: clamp(34px, calc((100dvh - 255px) / 9.8), 52px);
  --wordle-tile-sm: clamp(40px, calc((100dvh - 250px) / 9.4), 68px);
  --wordle-letter: clamp(17px, calc(var(--wordle-tile) * 0.46), 24px);
  --wordle-letter-sm: clamp(20px, calc(var(--wordle-tile-sm) * 0.46), 32px);
  --wordle-key: clamp(34px, calc((100dvh - 255px) / 11.2), 48px);
  --wordle-key-text: clamp(12px, calc(var(--wordle-key) * 0.3), 15px);
  --wordle-key-icon: clamp(16px, calc(var(--wordle-key) * 0.42), 20px);
  --wordle-keyboard-width: 580px;
}

@media (min-width: 640px) {
  .wordle-play {
    --wordle-key: clamp(36px, calc((100dvh - 250px) / 11.0), 62px);
    --wordle-key-text: clamp(13px, calc(var(--wordle-key) * 0.28), 17px);
    --wordle-key-icon: clamp(18px, calc(var(--wordle-key) * 0.38), 24px);
  }
}
</style>

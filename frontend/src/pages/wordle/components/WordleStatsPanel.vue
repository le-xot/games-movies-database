<script setup lang="ts">
import { AVATAR_FRAME_RULES } from '@gmdb/contract'
import { ArrowUpRight } from '@lucide/vue'
import { computed, ref, toRefs } from 'vue'
import { WordleGameStatus, WordleHistoryStatus } from '@/lib/api'
import { useWordle } from '@/pages/wordle/composables/use-wordle'
import {
  formatWordleDateShort,
  toWordleDateKey,
  weekdayShortRu,
} from '@/pages/wordle/constants/wordle-constants'
import { useAccountDialog } from '@/stores/use-account-dialog'
import type { WordleHistoryDayDTO } from '@/lib/api'

const wordle = useWordle()
const { state, stats } = toRefs(wordle)
const accountDialog = useAccountDialog()

const selectedHistoryKey = ref<string | null>(null)

const todayWinningAttempt = computed(() => {
  if (state.value?.status !== WordleGameStatus.WON) return null
  return state.value.attempts
})

const distributionRows = computed(() => {
  const counts = stats.value?.distribution ?? [0, 0, 0, 0, 0, 0]
  const max = Math.max(...counts, 1)
  return counts.map((count, index) => ({
    attempt: index + 1,
    count,
    percent: count === 0 ? 0 : Math.max(Math.round((count / max) * 100), 6),
    isToday: todayWinningAttempt.value === index + 1,
  }))
})

const frameTarget = AVATAR_FRAME_RULES.wordleStreak
const bestStreak = computed(() => stats.value?.maxStreak ?? 0)
const frameProgress = computed(() =>
  Math.min(Math.round((bestStreak.value / frameTarget) * 100), 100),
)
const isFrameUnlocked = computed(() => bestStreak.value >= frameTarget)

const history = computed(() => stats.value?.history ?? [])
const weekdayHeaders = computed(() =>
  history.value.slice(0, 7).map((day) => weekdayShortRu(day.date)),
)
const selectedHistoryDay = computed<WordleHistoryDayDTO | null>(() => {
  if (!selectedHistoryKey.value) return null
  return history.value.find((day) => toWordleDateKey(day.date) === selectedHistoryKey.value) ?? null
})

function toggleHistoryDay(date: string | Date) {
  const key = toWordleDateKey(date)
  selectedHistoryKey.value = selectedHistoryKey.value === key ? null : key
}

function historyDayNumber(date: string | Date): string {
  const day = Number(toWordleDateKey(date).split('-')[2])
  return Number.isNaN(day) ? '' : String(day)
}

function historyDayTooltip(day: WordleHistoryDayDTO): string {
  const date = formatWordleDateShort(day.date)
  if (day.status === WordleHistoryStatus.WON) {
    return day.attempts ? `${date} · победа (${day.attempts}/6)` : `${date} · победа`
  }
  if (day.status === WordleHistoryStatus.LOST) return `${date} · не угадано`
  return `${date} · пропуск`
}

function historyCellClass(status: WordleHistoryStatus): string {
  if (status === WordleHistoryStatus.WON) {
    return 'border-[#538d4e] bg-[#538d4e] font-semibold text-white'
  }
  if (status === WordleHistoryStatus.LOST) {
    return 'border-zinc-700 bg-zinc-700 text-zinc-200'
  }
  return 'border-white/[0.1] bg-transparent text-muted-foreground hover:border-white/25'
}
</script>

<template>
  <div role="tabpanel" class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
    <!-- 4 крупные цифры без рамок -->
    <div class="grid grid-cols-4 gap-2 border-b border-white/[0.08] pb-4">
      <div class="flex flex-col gap-0.5">
        <span class="text-foreground font-mono text-xl leading-tight font-bold tabular-nums">
          {{ stats?.played ?? 0 }}
        </span>
        <span class="text-muted-foreground text-[0.6875rem]">игр</span>
      </div>
      <div class="flex flex-col gap-0.5">
        <span class="font-mono text-xl leading-tight font-bold text-[#68b062] tabular-nums">
          {{ stats?.winRate ?? 0 }}%
        </span>
        <span class="text-muted-foreground text-[0.6875rem]">побед</span>
      </div>
      <div class="flex flex-col gap-0.5">
        <span class="text-foreground font-mono text-xl leading-tight font-bold tabular-nums">
          {{ stats?.currentStreak ?? 0 }}
        </span>
        <span class="text-muted-foreground text-[0.6875rem]">серия</span>
      </div>
      <div class="flex flex-col gap-0.5">
        <span class="text-foreground font-mono text-xl leading-tight font-bold tabular-nums">
          {{ stats?.avgAttempts ? stats.avgAttempts.toFixed(1) : '—' }}
        </span>
        <span class="text-muted-foreground text-[0.6875rem]">средн.</span>
      </div>
    </div>

    <!-- Прогресс до золотой рамки аватара (реальный чекпоинт из @gmdb/contract) -->
    <div class="flex flex-col gap-1.5">
      <div class="flex items-center justify-between gap-2 text-xs">
        <span class="font-medium text-amber-400">
          {{ isFrameUnlocked ? 'Золотая рамка «Серия» открыта' : 'Рамка «Серия»' }}
        </span>
        <button
          v-if="isFrameUnlocked"
          type="button"
          class="text-foreground focus-visible:ring-ring inline-flex shrink-0 cursor-pointer items-center gap-0.5 text-xs font-medium transition-colors hover:text-amber-300 focus-visible:ring-2 focus-visible:outline-none"
          @click="accountDialog.open()"
        >
          <span>Надеть</span>
          <ArrowUpRight class="size-3.5" aria-hidden="true" />
        </button>
        <span v-else class="text-muted-foreground font-mono text-[0.6875rem] tabular-nums">
          {{ Math.min(bestStreak, frameTarget) }} / {{ frameTarget }} дн.
        </span>
      </div>
      <div class="h-[3px] w-full overflow-hidden rounded-full bg-white/[0.08]">
        <div
          class="h-full rounded-full bg-amber-400 transition-[width] duration-300"
          :style="{ width: `${frameProgress}%` }"
        />
      </div>
      <p v-if="!isFrameUnlocked" class="text-muted-foreground text-[0.6875rem]">
        Золотая рамка аватара за {{ frameTarget }} дней подряд
      </p>
    </div>

    <!-- Распределение попыток 1–6 (нативный CSS без @unovis/d3) -->
    <div class="flex flex-col gap-2">
      <h3 class="text-muted-foreground text-xs font-medium">Распределение попыток</h3>
      <div class="flex flex-col gap-1.5">
        <div
          v-for="row in distributionRows"
          :key="row.attempt"
          class="flex items-center gap-2.5 font-mono text-xs tabular-nums"
        >
          <span class="text-muted-foreground w-3 text-right">{{ row.attempt }}</span>
          <div class="flex flex-1 items-center gap-2">
            <div
              v-if="row.count > 0"
              class="h-3.5 rounded-[2px] transition-[width] duration-300"
              :class="row.isToday ? 'bg-[#538d4e]' : 'bg-zinc-700'"
              :style="{ width: `${row.percent}%` }"
            />
            <span
              class="text-[0.6875rem]"
              :class="row.isToday ? 'font-bold text-[#68b062]' : 'text-muted-foreground'"
            >
              {{ row.count }}
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- 14-дневный календарь -->
    <div v-if="history.length > 0" class="flex flex-col gap-2">
      <h3 class="text-muted-foreground text-xs font-medium">Последние {{ history.length }} дней</h3>
      <div class="text-muted-foreground grid grid-cols-7 gap-1.5 text-center text-[0.625rem]">
        <span v-for="(label, idx) in weekdayHeaders" :key="`${label}-${idx}`">{{ label }}</span>
      </div>
      <div class="grid grid-cols-7 gap-1.5">
        <button
          v-for="(day, index) in history"
          :key="toWordleDateKey(day.date)"
          type="button"
          :title="historyDayTooltip(day)"
          :aria-label="historyDayTooltip(day)"
          :aria-pressed="selectedHistoryKey === toWordleDateKey(day.date)"
          class="focus-visible:ring-ring flex aspect-square cursor-pointer items-center justify-center rounded-[3px] border font-mono text-[0.6875rem] tabular-nums transition-colors focus-visible:ring-2 focus-visible:outline-none"
          :class="[
            historyCellClass(day.status),
            selectedHistoryKey === toWordleDateKey(day.date)
              ? 'ring-offset-background ring-2 ring-amber-400 ring-offset-1'
              : index === history.length - 1
                ? 'ring-foreground/80 ring-offset-background ring-1 ring-offset-1'
                : '',
          ]"
          @click="toggleHistoryDay(day.date)"
        >
          {{ historyDayNumber(day.date) }}
        </button>
      </div>
      <div class="text-muted-foreground min-h-4 text-[0.6875rem]">
        <span v-if="selectedHistoryDay" class="text-foreground/85">
          {{ historyDayTooltip(selectedHistoryDay) }}
        </span>
        <div v-else class="flex items-center gap-3">
          <span class="inline-flex items-center gap-1">
            <span class="size-2 rounded-[2px] bg-[#538d4e]" aria-hidden="true" />
            победа
          </span>
          <span class="inline-flex items-center gap-1">
            <span class="size-2 rounded-[2px] bg-zinc-700" aria-hidden="true" />
            проигрыш
          </span>
          <span class="inline-flex items-center gap-1">
            <span class="size-2 rounded-[2px] border border-white/25" aria-hidden="true" />
            пропуск
          </span>
        </div>
      </div>
    </div>

    <div
      class="text-muted-foreground mt-auto flex shrink-0 items-center justify-between border-t border-white/[0.08] pt-3 text-xs"
    >
      <span>
        Рекорд серии
        <strong class="text-foreground/90 font-mono font-semibold tabular-nums">
          {{ stats?.maxStreak ?? 0 }} дн.
        </strong>
      </span>
      <span>
        Ранг
        <strong class="text-foreground/90 font-mono font-semibold tabular-nums">
          {{ stats?.rank ? `№${stats.rank}` : '—' }}
        </strong>
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { AVATAR_FRAME_RULES } from '@gmdb/contract'
import { ArrowUpRight } from '@lucide/vue'
import { storeToRefs } from 'pinia'
import { computed, ref, toRefs, watch } from 'vue'
import UserAvatar from '@/components/user/UserAvatar.vue'
import { WordleGameStatus, WordleHistoryStatus } from '@/lib/api'
import WordleDailyLeaderboardRow from '@/pages/wordle/components/WordleDailyLeaderboardRow.vue'
import { useWordle } from '@/pages/wordle/composables/use-wordle'
import {
  computeDailySummary,
  formatWordleDateShort,
  sanitizeDisplayLogin,
  toWordleDateKey,
  weekdayShortRu,
} from '@/pages/wordle/constants/wordle-constants'
import { useAccountDialog } from '@/stores/use-account-dialog'
import { useLoginDialog } from '@/stores/use-login-dialog'
import { useUser } from '@/stores/use-user'
import type { WordleHistoryDayDTO, WordleLeaderboardEntryDTO } from '@/lib/api'
import type { WordleRailTab } from '@/pages/wordle/constants/wordle-constants'

const props = withDefaults(
  defineProps<{
    modelValue?: WordleRailTab
    previewMode?: 'popover' | 'inline'
    inSheet?: boolean
  }>(),
  {
    modelValue: 'today',
    previewMode: 'popover',
    inSheet: false,
  },
)

const emit = defineEmits<{
  'update:modelValue': [tab: WordleRailTab]
}>()

const wordle = useWordle()
const { isGuest, state, stats, leaderboard } = toRefs(wordle)
const { currentUserId } = storeToRefs(useUser())
const loginDialog = useLoginDialog()
const accountDialog = useAccountDialog()

const activeTab = ref<WordleRailTab>(props.modelValue)
const leaderSort = ref<'wins' | 'streak'>('wins')
const selectedHistoryKey = ref<string | null>(null)

watch(
  () => props.modelValue,
  (next) => {
    activeTab.value = next
  },
)

watch(isGuest, (guest) => {
  if (guest && activeTab.value === 'stats') {
    setTab('today')
  }
})

function setTab(tab: WordleRailTab) {
  activeTab.value = tab
  emit('update:modelValue', tab)
}

const dailyEntries = computed(() => leaderboard.value?.today?.entries ?? [])
const dailySummary = computed(() => computeDailySummary(dailyEntries.value))

const allTimeEntries = computed<WordleLeaderboardEntryDTO[]>(() => {
  const list = [...(leaderboard.value?.entries ?? [])]
  if (leaderSort.value === 'streak') {
    return list.sort(
      (a, b) =>
        b.currentStreak - a.currentStreak || b.wins - a.wins || a.login.localeCompare(b.login),
    )
  }
  return list
})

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
const yesterdayAnswer = computed(() => (state.value?.yesterdayAnswer ?? '').toUpperCase())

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

function isMe(userId: string): boolean {
  return Boolean(currentUserId.value) && userId === currentUserId.value
}
</script>

<template>
  <div
    class="flex min-h-0 flex-col"
    :class="inSheet ? 'max-h-[75dvh]' : 'h-full border-l border-white/[0.08] bg-white/[0.01]'"
  >
    <!-- Тонкие текстовые вкладки без коробок -->
    <div
      role="tablist"
      aria-label="Сводка Вордли"
      class="flex h-11 shrink-0 items-center gap-5 border-b border-white/[0.08] pl-5"
      :class="inSheet ? 'pr-12' : 'pr-5'"
    >
      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'today'"
        class="relative flex h-full cursor-pointer items-center gap-1.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        :class="
          activeTab === 'today'
            ? 'font-semibold text-foreground'
            : 'font-medium text-muted-foreground hover:text-foreground/80'
        "
        @click="setTab('today')"
      >
        <span>Сегодня</span>
        <span class="font-mono text-[0.6875rem] tabular-nums text-muted-foreground">
          {{ dailySummary.total }}
        </span>
        <span
          v-if="activeTab === 'today'"
          class="absolute inset-x-0 -bottom-px h-0.5 bg-foreground"
        />
      </button>

      <button
        v-if="!isGuest"
        type="button"
        role="tab"
        :aria-selected="activeTab === 'stats'"
        class="relative flex h-full cursor-pointer items-center text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        :class="
          activeTab === 'stats'
            ? 'font-semibold text-foreground'
            : 'font-medium text-muted-foreground hover:text-foreground/80'
        "
        @click="setTab('stats')"
      >
        <span>Статистика</span>
        <span
          v-if="activeTab === 'stats'"
          class="absolute inset-x-0 -bottom-px h-0.5 bg-foreground"
        />
      </button>

      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'leaders'"
        class="relative flex h-full cursor-pointer items-center text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        :class="
          activeTab === 'leaders'
            ? 'font-semibold text-foreground'
            : 'font-medium text-muted-foreground hover:text-foreground/80'
        "
        @click="setTab('leaders')"
      >
        <span>Лидеры</span>
        <span
          v-if="activeTab === 'leaders'"
          class="absolute inset-x-0 -bottom-px h-0.5 bg-foreground"
        />
      </button>
    </div>

    <!-- ВКЛАДКА 1: СЕГОДНЯ -->
    <div
      v-if="activeTab === 'today'"
      role="tabpanel"
      class="flex min-h-0 flex-1 flex-col px-5 py-4"
    >
      <div v-if="dailySummary.total > 0" class="mb-4 flex flex-col gap-2">
        <div class="flex items-baseline justify-between text-xs text-muted-foreground">
          <span>
            <strong class="font-mono font-semibold tabular-nums text-foreground">
              {{ dailySummary.winRate }}%
            </strong>
            угадали
          </span>
          <span v-if="dailySummary.avgAttempts > 0">
            ср.
            <strong class="font-mono font-semibold tabular-nums text-foreground">
              {{ dailySummary.avgAttempts }}
            </strong>
            попытки
          </span>
        </div>
        <div class="h-[3px] w-full overflow-hidden rounded-full bg-white/[0.08]">
          <div
            class="h-full rounded-full bg-[#538d4e] transition-[width] duration-300"
            :style="{ width: `${dailySummary.winRate}%` }"
          />
        </div>
      </div>

      <ul
        v-if="dailyEntries.length > 0"
        class="-mx-2.5 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pr-1"
      >
        <WordleDailyLeaderboardRow
          v-for="(entry, index) in dailyEntries"
          :key="entry.userId"
          :entry="entry"
          :rank="index + 1"
          :is-current-user="isMe(entry.userId)"
          :preview-mode="previewMode"
        />
      </ul>

      <div v-else class="flex flex-1 flex-col items-center justify-center gap-1 py-10 text-center">
        <p class="text-sm font-medium text-foreground/85">Сегодня ещё никто не доиграл</p>
        <p class="text-xs text-muted-foreground">Угадай слово дня и открой список первым</p>
      </div>

      <div
        class="mt-4 flex shrink-0 items-center justify-between border-t border-white/[0.08] pt-3 text-xs text-muted-foreground"
      >
        <template v-if="isGuest">
          <span>Войди, чтобы попасть в список</span>
          <button
            type="button"
            class="cursor-pointer font-medium text-foreground transition-opacity hover:opacity-80"
            @click="loginDialog.open()"
          >
            Войти →
          </button>
        </template>
        <template v-else>
          <span>
            Ранг
            <strong class="font-mono font-semibold tabular-nums text-foreground/90">
              {{ stats?.rank ? `№${stats.rank} / ${stats.totalPlayers}` : '—' }}
            </strong>
          </span>
          <span v-if="yesterdayAnswer">
            Вчера:
            <strong class="font-mono font-semibold tracking-wider text-foreground/90">
              {{ yesterdayAnswer }}
            </strong>
          </span>
        </template>
      </div>
    </div>

    <!-- ВКЛАДКА 2: СТАТИСТИКА -->
    <div
      v-else-if="activeTab === 'stats' && !isGuest"
      role="tabpanel"
      class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-4"
    >
      <!-- 4 крупные цифры без рамок -->
      <div class="grid grid-cols-4 gap-2 border-b border-white/[0.08] pb-4">
        <div class="flex flex-col gap-0.5">
          <span class="font-mono text-xl font-bold leading-tight tabular-nums text-foreground">
            {{ stats?.played ?? 0 }}
          </span>
          <span class="text-[0.6875rem] text-muted-foreground">игр</span>
        </div>
        <div class="flex flex-col gap-0.5">
          <span class="font-mono text-xl font-bold leading-tight tabular-nums text-[#68b062]">
            {{ stats?.winRate ?? 0 }}%
          </span>
          <span class="text-[0.6875rem] text-muted-foreground">побед</span>
        </div>
        <div class="flex flex-col gap-0.5">
          <span class="font-mono text-xl font-bold leading-tight tabular-nums text-foreground">
            {{ stats?.currentStreak ?? 0 }}
          </span>
          <span class="text-[0.6875rem] text-muted-foreground">серия</span>
        </div>
        <div class="flex flex-col gap-0.5">
          <span class="font-mono text-xl font-bold leading-tight tabular-nums text-foreground">
            {{ stats?.avgAttempts ? stats.avgAttempts.toFixed(1) : '—' }}
          </span>
          <span class="text-[0.6875rem] text-muted-foreground">средн.</span>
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
            class="inline-flex shrink-0 cursor-pointer items-center gap-0.5 text-xs font-medium text-foreground transition-colors hover:text-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            @click="accountDialog.open()"
          >
            <span>Надеть</span>
            <ArrowUpRight class="size-3.5" aria-hidden="true" />
          </button>
          <span v-else class="font-mono text-[0.6875rem] tabular-nums text-muted-foreground">
            {{ Math.min(bestStreak, frameTarget) }} / {{ frameTarget }} дн.
          </span>
        </div>
        <div class="h-[3px] w-full overflow-hidden rounded-full bg-white/[0.08]">
          <div
            class="h-full rounded-full bg-amber-400 transition-[width] duration-300"
            :style="{ width: `${frameProgress}%` }"
          />
        </div>
        <p v-if="!isFrameUnlocked" class="text-[0.6875rem] text-muted-foreground">
          Золотая рамка аватара за {{ frameTarget }} дней подряд
        </p>
      </div>

      <!-- Распределение попыток 1–6 (нативный CSS без @unovis/d3) -->
      <div class="flex flex-col gap-2">
        <h3 class="text-xs font-medium text-muted-foreground">Распределение попыток</h3>
        <div class="flex flex-col gap-1.5">
          <div
            v-for="row in distributionRows"
            :key="row.attempt"
            class="flex items-center gap-2.5 font-mono text-xs tabular-nums"
          >
            <span class="w-3 text-right text-muted-foreground">{{ row.attempt }}</span>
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
        <h3 class="text-xs font-medium text-muted-foreground">
          Последние {{ history.length }} дней
        </h3>
        <div class="grid grid-cols-7 gap-1.5 text-center text-[0.625rem] text-muted-foreground">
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
            class="flex aspect-square cursor-pointer items-center justify-center rounded-[3px] border font-mono text-[0.6875rem] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            :class="[
              historyCellClass(day.status),
              selectedHistoryKey === toWordleDateKey(day.date)
                ? 'ring-2 ring-amber-400 ring-offset-1 ring-offset-background'
                : index === history.length - 1
                  ? 'ring-1 ring-foreground/80 ring-offset-1 ring-offset-background'
                  : '',
            ]"
            @click="toggleHistoryDay(day.date)"
          >
            {{ historyDayNumber(day.date) }}
          </button>
        </div>
        <div class="min-h-4 text-[0.6875rem] text-muted-foreground">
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
        class="mt-auto flex shrink-0 items-center justify-between border-t border-white/[0.08] pt-3 text-xs text-muted-foreground"
      >
        <span>
          Рекорд серии
          <strong class="font-mono font-semibold tabular-nums text-foreground/90">
            {{ stats?.maxStreak ?? 0 }} дн.
          </strong>
        </span>
        <span>
          Ранг
          <strong class="font-mono font-semibold tabular-nums text-foreground/90">
            {{ stats?.rank ? `№${stats.rank}` : '—' }}
          </strong>
        </span>
      </div>
    </div>

    <!-- ВКЛАДКА 3: ЛИДЕРЫ -->
    <div v-else role="tabpanel" class="flex min-h-0 flex-1 flex-col px-5 py-4">
      <div class="mb-3 flex items-center justify-between gap-2">
        <div class="flex items-center gap-1">
          <button
            type="button"
            :aria-pressed="leaderSort === 'wins'"
            class="cursor-pointer rounded-md px-2 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            :class="
              leaderSort === 'wins'
                ? 'bg-white/[0.08] font-semibold text-foreground'
                : 'text-muted-foreground hover:text-foreground/80'
            "
            @click="leaderSort = 'wins'"
          >
            По победам
          </button>
          <button
            type="button"
            :aria-pressed="leaderSort === 'streak'"
            class="cursor-pointer rounded-md px-2 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            :class="
              leaderSort === 'streak'
                ? 'bg-white/[0.08] font-semibold text-foreground'
                : 'text-muted-foreground hover:text-foreground/80'
            "
            @click="leaderSort = 'streak'"
          >
            По серии
          </button>
        </div>
        <span class="pr-0.5 text-[0.6875rem] text-muted-foreground">
          {{ leaderSort === 'streak' ? 'Текущая серия' : 'Побед' }}
        </span>
      </div>

      <ul
        v-if="allTimeEntries.length > 0"
        class="-mx-2.5 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pr-1"
      >
        <li
          v-for="(entry, index) in allTimeEntries"
          :key="entry.userId"
          class="flex items-center gap-2.5 rounded-lg px-2.5 py-2"
          :class="isMe(entry.userId) ? 'bg-white/[0.055]' : 'hover:bg-white/[0.035]'"
        >
          <span
            class="w-4 shrink-0 text-right font-mono text-xs tabular-nums"
            :class="index === 0 ? 'font-bold text-amber-400' : 'text-muted-foreground'"
          >
            {{ index + 1 }}
          </span>
          <UserAvatar
            :profile-image-url="entry.profileImageUrl"
            :login="entry.login"
            :frame-id="entry.avatarFrameId"
            size="size-8"
          />
          <div class="min-w-0 flex-1">
            <p
              class="truncate text-sm"
              :class="isMe(entry.userId) ? 'font-semibold' : 'font-medium'"
            >
              {{ sanitizeDisplayLogin(entry.login) }}
            </p>
            <p class="text-xs text-muted-foreground">
              <template v-if="entry.wins > 0">
                ср. {{ entry.avgAttempts }} · {{ entry.winRate }}% побед
              </template>
              <template v-else>побед пока нет</template>
            </p>
          </div>
          <span class="shrink-0 pr-0.5 font-mono text-sm font-bold tabular-nums text-foreground">
            <template v-if="leaderSort === 'streak'">
              {{ entry.currentStreak
              }}<span class="ml-0.5 text-[0.6875rem] font-normal text-muted-foreground">дн.</span>
            </template>
            <template v-else>
              {{ entry.wins }}
            </template>
          </span>
        </li>
      </ul>

      <p v-else class="py-10 text-center text-sm text-muted-foreground">Пока никто не сыграл</p>

      <div
        class="mt-4 flex shrink-0 items-center justify-between border-t border-white/[0.08] pt-3 text-xs text-muted-foreground"
      >
        <span>
          Игроков
          <strong class="font-mono font-semibold tabular-nums text-foreground/90">
            {{ leaderboard?.totalPlayers ?? 0 }}
          </strong>
        </span>
        <span>
          Партий
          <strong class="font-mono font-semibold tabular-nums text-foreground/90">
            {{ leaderboard?.totalGames ?? 0 }}
          </strong>
        </span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Flame, Trophy } from '@lucide/vue'
import { storeToRefs } from 'pinia'
import { computed, ref, toRefs } from 'vue'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import { Skeleton } from '@/components/ui/skeleton'
import UserAvatar from '@/components/user/UserAvatar.vue'
import { isInitialStateLoad, useWordle } from '@/pages/wordle/composables/use-wordle'
import {
  WORDLE_LEADERBOARD_SORT_OPTIONS,
  formatLeaderboardStreakSummary,
  isAtPersonalStreakRecord,
  sanitizeDisplayLogin,
  sortWordleLeaderboard,
} from '@/pages/wordle/constants/wordle-constants'
import { useUser } from '@/stores/use-user'
import type { WordleLeaderboardEntryDTO } from '@/lib/api'
import type { WordleLeaderboardSort } from '@/pages/wordle/constants/wordle-constants'

const wordle = useWordle()
const { leaderboard, isLeaderboardLoading, leaderboardError } = toRefs(wordle)
const { currentUserId } = storeToRefs(useUser())

const leaderSort = ref<WordleLeaderboardSort>('wins')

const isInitialLoading = computed(() =>
  isInitialStateLoad(isLeaderboardLoading.value, leaderboard.value),
)

const allTimeEntries = computed<WordleLeaderboardEntryDTO[]>(() =>
  sortWordleLeaderboard(leaderboard.value?.entries ?? [], leaderSort.value),
)

const totalPlayers = computed(() => leaderboard.value?.totalPlayers ?? 0)
const isTopSlice = computed(
  () => allTimeEntries.value.length > 0 && totalPlayers.value > allTimeEntries.value.length,
)

const columnLabel = computed(
  () =>
    WORDLE_LEADERBOARD_SORT_OPTIONS.find((option) => option.value === leaderSort.value)
      ?.columnLabel ?? '',
)

function isMe(userId: string): boolean {
  return Boolean(currentUserId.value) && userId === currentUserId.value
}

function isTopLeader(entry: WordleLeaderboardEntryDTO, index: number): boolean {
  if (index !== 0) return false
  if (leaderSort.value === 'streak') return entry.currentStreak > 0
  if (leaderSort.value === 'record') return entry.maxStreak > 0
  return entry.wins > 0
}
</script>

<template>
  <div role="tabpanel" class="flex min-h-0 flex-1 flex-col px-5 py-4">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
      <div role="group" aria-label="Сортировка лидеров" class="flex items-center gap-1">
        <button
          v-for="option in WORDLE_LEADERBOARD_SORT_OPTIONS"
          :key="option.value"
          type="button"
          :aria-pressed="leaderSort === option.value"
          :title="option.title"
          class="focus-visible:ring-ring cursor-pointer rounded-md px-2 py-1.5 text-xs whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none sm:py-1"
          :class="
            leaderSort === option.value
              ? 'text-foreground bg-white/[0.08] font-semibold'
              : 'text-muted-foreground hover:text-foreground/80'
          "
          @click="leaderSort = option.value"
        >
          {{ option.label }}
        </button>
      </div>
      <span class="text-muted-foreground pr-0.5 text-[0.6875rem] whitespace-nowrap">
        {{ columnLabel }}
      </span>
    </div>

    <div v-if="isInitialLoading" class="flex flex-1 flex-col gap-2">
      <Skeleton v-for="item in 6" :key="item" class="h-12 w-full rounded-lg" />
    </div>

    <div
      v-else-if="leaderboardError && !leaderboard"
      class="flex flex-1 items-center justify-center"
    >
      <ErrorRetry
        variant="block"
        message="Не удалось загрузить таблицу лидеров"
        @retry="wordle.refetchLeaderboard()"
      />
    </div>

    <ul
      v-else-if="allTimeEntries.length > 0"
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
          :class="isTopLeader(entry, index) ? 'font-bold text-amber-400' : 'text-muted-foreground'"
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
          <p class="truncate text-sm" :class="isMe(entry.userId) ? 'font-semibold' : 'font-medium'">
            {{ sanitizeDisplayLogin(entry.login) }}
          </p>
          <p class="text-muted-foreground truncate text-xs">
            <template v-if="entry.wins > 0">
              ср. {{ entry.avgAttempts }} · {{ entry.winRate }}% побед
            </template>
            <template v-else>побед пока нет</template>
          </p>
        </div>

        <span
          v-if="leaderSort === 'wins'"
          class="shrink-0 pr-0.5 font-mono text-sm tabular-nums"
          :class="
            entry.wins > 0 ? 'text-foreground font-bold' : 'text-muted-foreground font-medium'
          "
        >
          {{ entry.wins }}
        </span>

        <div
          v-else-if="leaderSort === 'streak'"
          :title="formatLeaderboardStreakSummary(entry)"
          class="flex shrink-0 flex-col items-end pr-0.5 font-mono tabular-nums"
        >
          <span class="sr-only">{{ formatLeaderboardStreakSummary(entry) }}</span>
          <span
            aria-hidden="true"
            class="inline-flex items-center gap-1 text-sm leading-tight"
            :class="
              entry.currentStreak > 0
                ? 'text-foreground font-bold'
                : 'text-muted-foreground font-medium'
            "
          >
            <Flame
              v-if="entry.currentStreak > 0"
              class="size-3 shrink-0 text-[#68b062]"
              aria-hidden="true"
            />
            <span>
              {{ entry.currentStreak }}
              <span class="text-muted-foreground text-[0.6875rem] font-normal">дн.</span>
            </span>
          </span>
          <span
            aria-hidden="true"
            class="mt-0.5 text-[0.6875rem] leading-tight"
            :class="isAtPersonalStreakRecord(entry) ? 'text-amber-400/85' : 'text-muted-foreground'"
          >
            рекорд {{ entry.maxStreak }}
          </span>
        </div>

        <div
          v-else
          :title="formatLeaderboardStreakSummary(entry)"
          class="flex shrink-0 flex-col items-end pr-0.5 font-mono tabular-nums"
        >
          <span class="sr-only">{{ formatLeaderboardStreakSummary(entry) }}</span>
          <span
            aria-hidden="true"
            class="inline-flex items-center gap-1 text-sm leading-tight"
            :class="
              entry.maxStreak > 0
                ? 'text-foreground font-bold'
                : 'text-muted-foreground font-medium'
            "
          >
            <Trophy
              v-if="entry.maxStreak > 0"
              class="size-3 shrink-0 text-amber-400"
              aria-hidden="true"
            />
            <span>
              {{ entry.maxStreak }}
              <span class="text-muted-foreground text-[0.6875rem] font-normal">дн.</span>
            </span>
          </span>
          <span
            aria-hidden="true"
            class="mt-0.5 text-[0.6875rem] leading-tight"
            :class="entry.currentStreak > 0 ? 'text-[#68b062]' : 'text-muted-foreground'"
          >
            сейчас {{ entry.currentStreak }}
          </span>
        </div>
      </li>
    </ul>

    <p v-else class="text-muted-foreground py-10 text-center text-sm">Пока никто не сыграл</p>

    <div
      class="text-muted-foreground mt-4 flex shrink-0 items-center justify-between border-t border-white/[0.08] pt-3 text-xs"
    >
      <span
        v-if="isTopSlice"
        :title="`Показаны ${allTimeEntries.length} лучших игроков по числу побед`"
      >
        Топ-{{ allTimeEntries.length }} из
        <strong class="text-foreground/90 font-mono font-semibold tabular-nums">
          {{ totalPlayers }}
        </strong>
      </span>
      <span v-else>
        Игроков
        <strong class="text-foreground/90 font-mono font-semibold tabular-nums">
          {{ totalPlayers }}
        </strong>
      </span>
      <span>
        Партий
        <strong class="text-foreground/90 font-mono font-semibold tabular-nums">
          {{ leaderboard?.totalGames ?? 0 }}
        </strong>
      </span>
    </div>
  </div>
</template>

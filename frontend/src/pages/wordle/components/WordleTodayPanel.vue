<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, toRefs } from 'vue'
import WordleDailyLeaderboardRow from '@/pages/wordle/components/WordleDailyLeaderboardRow.vue'
import { useWordle } from '@/pages/wordle/composables/use-wordle'
import { computeDailySummary } from '@/pages/wordle/constants/wordle-constants'
import { useLoginDialog } from '@/stores/use-login-dialog'
import { useUser } from '@/stores/use-user'

withDefaults(
  defineProps<{
    previewMode?: 'popover' | 'inline'
  }>(),
  {
    previewMode: 'popover',
  },
)

const wordle = useWordle()
const { isGuest, state, stats, leaderboard } = toRefs(wordle)
const { currentUserId } = storeToRefs(useUser())
const loginDialog = useLoginDialog()

const dailyEntries = computed(() => leaderboard.value?.today?.entries ?? [])
const dailySummary = computed(() => computeDailySummary(dailyEntries.value))
const yesterdayAnswer = computed(() => (state.value?.yesterdayAnswer ?? '').toUpperCase())

function isMe(userId: string): boolean {
  return Boolean(currentUserId.value) && userId === currentUserId.value
}
</script>

<template>
  <div role="tabpanel" class="flex min-h-0 flex-1 flex-col px-5 py-4">
    <div v-if="dailySummary.total > 0" class="mb-4 flex flex-col gap-2">
      <div class="text-muted-foreground flex items-baseline justify-between text-xs">
        <span>
          <strong class="text-foreground font-mono font-semibold tabular-nums">
            {{ dailySummary.winRate }}%
          </strong>
          угадали
        </span>
        <span v-if="dailySummary.avgAttempts > 0">
          ср.
          <strong class="text-foreground font-mono font-semibold tabular-nums">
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
      <p class="text-foreground/85 text-sm font-medium">Сегодня ещё никто не доиграл</p>
      <p class="text-muted-foreground text-xs">Угадай слово дня и открой список первым</p>
    </div>

    <div
      class="text-muted-foreground mt-4 flex shrink-0 items-center justify-between border-t border-white/[0.08] pt-3 text-xs"
    >
      <template v-if="isGuest">
        <span>Войди, чтобы попасть в список</span>
        <button
          type="button"
          class="text-foreground cursor-pointer font-medium transition-opacity hover:opacity-80"
          @click="loginDialog.open()"
        >
          Войти →
        </button>
      </template>
      <template v-else>
        <span>
          Ранг
          <strong class="text-foreground/90 font-mono font-semibold tabular-nums">
            {{ stats?.rank ? `№${stats.rank} / ${stats.totalPlayers}` : '—' }}
          </strong>
        </span>
        <span v-if="yesterdayAnswer">
          Вчера:
          <strong class="text-foreground/90 font-mono font-semibold tracking-wider">
            {{ yesterdayAnswer }}
          </strong>
        </span>
      </template>
    </div>
  </div>
</template>

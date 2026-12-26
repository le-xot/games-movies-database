<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, ref, toRefs } from 'vue'
import UserAvatar from '@/components/user/UserAvatar.vue'
import { useWordle } from '@/pages/wordle/composables/use-wordle'
import { sanitizeDisplayLogin } from '@/pages/wordle/constants/wordle-constants'
import { useUser } from '@/stores/use-user'
import type { WordleLeaderboardEntryDTO } from '@/lib/api'

const wordle = useWordle()
const { leaderboard } = toRefs(wordle)
const { currentUserId } = storeToRefs(useUser())

const leaderSort = ref<'wins' | 'streak'>('wins')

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

function isMe(userId: string): boolean {
  return Boolean(currentUserId.value) && userId === currentUserId.value
}
</script>

<template>
  <div role="tabpanel" class="flex min-h-0 flex-1 flex-col px-5 py-4">
    <div class="mb-3 flex items-center justify-between gap-2">
      <div class="flex items-center gap-1">
        <button
          type="button"
          :aria-pressed="leaderSort === 'wins'"
          class="focus-visible:ring-ring cursor-pointer rounded-md px-2 py-1 text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none"
          :class="
            leaderSort === 'wins'
              ? 'text-foreground bg-white/[0.08] font-semibold'
              : 'text-muted-foreground hover:text-foreground/80'
          "
          @click="leaderSort = 'wins'"
        >
          По победам
        </button>
        <button
          type="button"
          :aria-pressed="leaderSort === 'streak'"
          class="focus-visible:ring-ring cursor-pointer rounded-md px-2 py-1 text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none"
          :class="
            leaderSort === 'streak'
              ? 'text-foreground bg-white/[0.08] font-semibold'
              : 'text-muted-foreground hover:text-foreground/80'
          "
          @click="leaderSort = 'streak'"
        >
          По серии
        </button>
      </div>
      <span class="text-muted-foreground pr-0.5 text-[0.6875rem]">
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
          <p class="truncate text-sm" :class="isMe(entry.userId) ? 'font-semibold' : 'font-medium'">
            {{ sanitizeDisplayLogin(entry.login) }}
          </p>
          <p class="text-muted-foreground text-xs">
            <template v-if="entry.wins > 0">
              ср. {{ entry.avgAttempts }} · {{ entry.winRate }}% побед
            </template>
            <template v-else>побед пока нет</template>
          </p>
        </div>
        <span class="text-foreground shrink-0 pr-0.5 font-mono text-sm font-bold tabular-nums">
          <template v-if="leaderSort === 'streak'">
            {{ entry.currentStreak
            }}<span class="text-muted-foreground ml-0.5 text-[0.6875rem] font-normal">дн.</span>
          </template>
          <template v-else>
            {{ entry.wins }}
          </template>
        </span>
      </li>
    </ul>

    <p v-else class="text-muted-foreground py-10 text-center text-sm">Пока никто не сыграл</p>

    <div
      class="text-muted-foreground mt-4 flex shrink-0 items-center justify-between border-t border-white/[0.08] pt-3 text-xs"
    >
      <span>
        Игроков
        <strong class="text-foreground/90 font-mono font-semibold tabular-nums">
          {{ leaderboard?.totalPlayers ?? 0 }}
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

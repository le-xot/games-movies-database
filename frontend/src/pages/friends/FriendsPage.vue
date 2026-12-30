<script setup lang="ts">
import { RotateCcw, Search, SearchX, Users, X } from '@lucide/vue'
import { storeToRefs } from 'pinia'
import { computed, ref, toRefs } from 'vue'
import { RouterLink } from 'vue-router'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import { useBadgeSelect } from '@/components/media/badge/composables/use-badge-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import UserAvatar from '@/components/user/UserAvatar.vue'
import { GRADE_VOCABULARY } from '@/lib/record-vocabulary'
import { useFriends } from '@/pages/friends/composables/use-friends'
import {
  activityRanks,
  countsOf,
  filterMembers,
  proportionSegments,
  sortMembers,
  type FriendsSort,
} from '@/pages/friends/friends-members'
import { useUser } from '@/stores/use-user'
import { getTopGrade } from '@/utils/friends-rating'
import { pluralRu } from '@/utils/plural-ru'
import type { FriendsMemberEntity } from '@/lib/api'

const NEUTRAL_COLOR = '#333333'
const PARTICIPANT_FORMS = ['участник', 'участника', 'участников'] as const
const RATING_FORMS = ['оценка', 'оценки', 'оценок'] as const

const friends = useFriends()
const { items, members, isLoading, error } = toRefs(friends)
const { currentUserId } = storeToRefs(useUser())
const { gradeTags } = useBadgeSelect()

const query = ref('')
const sort = ref<FriendsSort>('activity')

const isInitialLoading = computed(() => isLoading.value && !members.value)
const ranks = computed(() => activityRanks(items.value))
const visible = computed(() => sortMembers(filterMembers(items.value, query.value), sort.value))

const participantsLabel = computed(() => {
  if (isInitialLoading.value || error.value) return ''
  const count = items.value.length
  return `${count} ${pluralRu(count, PARTICIPANT_FORMS)}`
})

function favoriteColor(member: FriendsMemberEntity): string {
  const grade = getTopGrade(countsOf(member))
  return grade ? GRADE_VOCABULARY[grade].tone : NEUTRAL_COLOR
}

function rankOf(member: FriendsMemberEntity): number | null {
  if (sort.value !== 'activity') return null
  const rank = ranks.value.get(member.userId)
  return rank !== undefined && rank <= 3 ? rank : null
}

function ratingsLabel(total: number): string {
  return `${total} ${pluralRu(total, RATING_FORMS)}`
}

function isSelf(member: FriendsMemberEntity): boolean {
  return currentUserId.value === member.userId
}

function retry() {
  void friends.refetch()
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <header class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div class="flex items-baseline gap-2.5">
        <h1 class="text-foreground text-2xl font-semibold tracking-tight">Друзья</h1>
        <Skeleton v-if="isInitialLoading" class="h-4 w-20" aria-hidden="true" />
        <span v-else-if="participantsLabel" class="text-muted-foreground text-sm tabular-nums">
          {{ participantsLabel }}
        </span>
      </div>

      <div v-if="items.length" class="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div class="relative">
          <Search
            aria-hidden="true"
            class="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          />
          <Input
            v-model="query"
            placeholder="Найти по логину"
            aria-label="Найти по логину"
            class="placeholder:text-muted-foreground/80 h-9 border-white/[0.1] bg-white/[0.03] pr-9 pl-9 focus-visible:border-white/25 sm:w-56"
          />
          <button
            v-if="query.length > 0"
            type="button"
            aria-label="Очистить поиск"
            class="text-muted-foreground hover:text-foreground focus-visible:ring-ring focus-visible:text-foreground absolute inset-y-0 end-0 flex cursor-pointer items-center justify-center rounded-md px-2.5 transition-colors focus-visible:ring-2 focus-visible:outline-none"
            @click="query = ''"
          >
            <X class="size-4" aria-hidden="true" />
          </button>
        </div>
        <div
          class="inline-flex self-start rounded-md border p-0.5"
          role="group"
          aria-label="Сортировка"
        >
          <Button
            size="sm"
            :variant="sort === 'activity' ? 'secondary' : 'ghost'"
            :aria-pressed="sort === 'activity'"
            @click="sort = 'activity'"
          >
            По активности
          </Button>
          <Button
            size="sm"
            :variant="sort === 'name' ? 'secondary' : 'ghost'"
            :aria-pressed="sort === 'name'"
            @click="sort = 'name'"
          >
            По имени
          </Button>
        </div>
      </div>
    </header>

    <ErrorRetry v-if="error" variant="block" :message="error" @retry="retry" />

    <ul v-else-if="isInitialLoading" class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <li
        v-for="n in 6"
        :key="n"
        class="flex h-44 animate-pulse flex-col gap-5 rounded-xl border border-white/10 p-5"
      >
        <div class="flex items-center gap-4">
          <div class="size-16 shrink-0 rounded-full bg-zinc-700" />
          <div class="flex flex-1 flex-col gap-2">
            <div class="h-4 w-1/2 rounded bg-zinc-700" />
            <div class="h-3 w-1/3 rounded bg-zinc-700" />
          </div>
        </div>
        <div class="mt-auto h-2 w-full rounded-full bg-zinc-700" />
      </li>
    </ul>

    <div
      v-else-if="items.length === 0"
      class="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] px-6 py-16 text-center"
    >
      <div
        class="text-muted-foreground flex size-11 items-center justify-center rounded-full border border-white/10 bg-white/[0.04]"
      >
        <Users class="size-5" aria-hidden="true" />
      </div>
      <div class="flex flex-col gap-1">
        <p class="text-foreground text-sm font-medium">Пока никто не голосовал</p>
        <p class="text-muted-foreground text-xs">Оцени любую запись в каталоге — стань первым</p>
      </div>
    </div>

    <div
      v-else-if="visible.length === 0"
      class="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] px-6 py-16 text-center"
    >
      <div
        class="text-muted-foreground flex size-11 items-center justify-center rounded-full border border-white/10 bg-white/[0.04]"
      >
        <SearchX class="size-5" aria-hidden="true" />
      </div>
      <div class="flex flex-col gap-1">
        <p class="text-foreground text-sm font-medium">Никого не нашлось</p>
        <p class="text-muted-foreground text-xs">По запросу «{{ query }}» участников нет</p>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        class="mt-1 h-8 gap-1.5 text-xs"
        @click="query = ''"
      >
        <RotateCcw class="size-3.5" aria-hidden="true" />
        <span>Сбросить поиск</span>
      </Button>
    </div>

    <ul v-else class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <li v-for="member in visible" :key="member.userId" class="flex">
        <RouterLink
          :to="{ name: 'user-ratings', params: { id: member.userId } }"
          class="group focus-visible:ring-ring relative flex w-full flex-col gap-5 overflow-hidden rounded-xl border p-5 transition duration-200 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-black/40 focus-visible:ring-2 focus-visible:outline-none"
          :class="isSelf(member) ? 'border-white/40' : 'border-white/10'"
          :style="{
            backgroundImage: `linear-gradient(160deg, ${favoriteColor(member)}55 0%, transparent 60%)`,
          }"
        >
          <span
            v-if="rankOf(member)"
            class="absolute top-4 right-4 rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums"
            :class="
              rankOf(member) === 1
                ? 'border-amber-400/50 bg-amber-400/15 text-amber-300'
                : 'text-muted-foreground border-white/15'
            "
          >
            #{{ rankOf(member) }}
          </span>

          <div class="flex items-center gap-4">
            <!-- Рамка каталога заменяет цветную обводку по любимой оценке: две
                 рамки друг на друге дали бы двойной контур. -->
            <UserAvatar
              :profile-image-url="member.profileImageUrl"
              :login="member.login"
              :frame-id="member.avatarFrameId"
              size="size-16"
              class="shrink-0"
              :class="member.avatarFrameId ? '' : 'border-2'"
              :style="member.avatarFrameId ? undefined : { borderColor: favoriteColor(member) }"
              fallback-class="text-lg font-semibold"
            />
            <div class="flex min-w-0 flex-col gap-1">
              <div class="flex items-center gap-2">
                <span class="truncate text-lg font-semibold">{{ member.login }}</span>
                <span
                  v-if="isSelf(member)"
                  class="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[0.625rem] tracking-wider uppercase"
                >
                  ты
                </span>
              </div>
              <span class="text-muted-foreground text-sm tabular-nums">
                {{ ratingsLabel(member.total) }}
              </span>
            </div>
          </div>

          <div class="mt-auto flex flex-col gap-3">
            <div class="flex h-2 w-full overflow-hidden rounded-full bg-white/10">
              <span
                v-for="segment in proportionSegments(countsOf(member))"
                :key="segment.grade"
                class="h-full"
                :style="{
                  width: `${segment.share * 100}%`,
                  backgroundColor: GRADE_VOCABULARY[segment.grade].tone,
                }"
              />
            </div>
            <div class="flex flex-wrap gap-1.5">
              <span
                v-for="segment in proportionSegments(countsOf(member))"
                :key="segment.grade"
                class="inline-flex items-center gap-1 rounded-full border border-white/10 bg-black/20 px-2 py-0.5 text-xs tabular-nums"
                :title="gradeTags[segment.grade].label"
              >
                {{ gradeTags[segment.grade].name }} {{ segment.count }}
              </span>
            </div>
          </div>
        </RouterLink>
      </li>
    </ul>
  </div>
</template>

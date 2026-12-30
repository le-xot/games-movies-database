<script setup lang="ts">
import { Check, Copy, Search, Trash2, Users, X } from '@lucide/vue'
import { useClipboard } from '@vueuse/core'
import { computed, ref } from 'vue'
import { toast } from 'vue-sonner'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import UserAvatar from '@/components/user/UserAvatar.vue'
import { UserRole } from '@/lib/api'
import { PLATFORM_REGISTRY, type PlatformMeta } from '@/lib/platform-registry'
import PlatformBadge from '@/pages/studio/components/PlatformBadge.vue'
import {
  formatStudioFullDate,
  formatStudioShortDate,
} from '@/pages/studio/composables/studio-date-format'
import {
  STUDIO_PLATFORM_ORDER,
  computePlatformUserCounts,
  filterStudioUsers,
  sortUserAccounts,
  type StudioUsersPlatformFilter,
} from '@/pages/studio/composables/studio-users-helpers'
import { useStudioUsers } from '@/pages/studio/composables/use-studio-users'
import { pluralRu } from '@/utils/plural-ru'

const USER_FORMS = ['пользователь', 'пользователя', 'пользователей'] as const
const PLATFORM_FILTERS: readonly PlatformMeta[] = STUDIO_PLATFORM_ORDER.map(
  (platform) => PLATFORM_REGISTRY[platform],
)

const { users, accounts, isLoading, error, fetchUsers, deleteUser } = useStudioUsers()
const query = ref('')
const platformFilter = ref<StudioUsersPlatformFilter>('all')

const revealedIds = ref<Set<string>>(new Set())
const {
  copy,
  copied,
  text: copiedText,
  isSupported: isClipboardSupported,
} = useClipboard({ copiedDuring: 2000 })

const platformCounts = computed(() => computePlatformUserCounts(users.value, accounts.value))

const hasActiveFilters = computed(
  () => query.value.trim().length > 0 || platformFilter.value !== 'all',
)

const sortedAccountsByUser = computed(() => {
  const map: Record<string, ReturnType<typeof sortUserAccounts>> = {}
  for (const user of users.value) {
    map[user.id] = sortUserAccounts(accounts.value[user.id])
  }
  return map
})

const filteredUsers = computed(() =>
  filterStudioUsers(users.value, accounts.value, {
    query: query.value,
    platform: platformFilter.value,
  }),
)

const usersCountLabel = computed(() => {
  if (isLoading.value || error.value) return ''
  const total = users.value.length
  if (hasActiveFilters.value) {
    return `${filteredUsers.value.length} из ${total}`
  }
  return `${total} ${pluralRu(total, USER_FORMS)}`
})

function resetFilters() {
  query.value = ''
  platformFilter.value = 'all'
}

function toggleId(id: string) {
  const next = new Set(revealedIds.value)
  if (next.has(id)) {
    next.delete(id)
  } else {
    next.add(id)
  }
  revealedIds.value = next
}

function isIdCopied(id: string): boolean {
  return copied.value && copiedText.value === id
}

async function copyId(id: string) {
  if (!isClipboardSupported.value) {
    toast.error('Не удалось скопировать ID')
    return
  }
  try {
    await copy(id)
    if (copied.value) {
      toast.success('ID скопирован')
    } else {
      toast.error('Не удалось скопировать ID')
    }
  } catch {
    toast.error('Не удалось скопировать ID')
  }
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <header class="flex flex-col gap-1">
      <div class="flex items-baseline gap-2.5">
        <h1 class="text-2xl font-semibold tracking-tight">Пользователи</h1>
        <Skeleton v-if="isLoading" class="h-4 w-16" aria-hidden="true" />
        <span v-else-if="usersCountLabel" class="text-muted-foreground text-sm tabular-nums">
          {{ usersCountLabel }}
        </span>
      </div>
      <p class="text-muted-foreground text-sm">
        Роли, привязанные платформы и управление учётными записями.
      </p>
    </header>

    <div
      v-if="!isLoading && !error && users.length"
      class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <div class="flex flex-wrap items-center gap-1.5">
        <Button
          size="sm"
          :variant="platformFilter === 'all' ? 'secondary' : 'ghost'"
          class="h-8 gap-1.5"
          @click="platformFilter = 'all'"
        >
          <span>Все</span>
          <span class="text-muted-foreground text-[0.6875rem] tabular-nums">
            {{ platformCounts.all }}
          </span>
        </Button>

        <Button
          v-for="item in PLATFORM_FILTERS"
          :key="item.platform"
          size="sm"
          :variant="platformFilter === item.platform ? 'secondary' : 'ghost'"
          class="h-8 gap-1.5"
          :class="
            platformCounts.byPlatform[item.platform] === 0 && platformFilter !== item.platform
              ? 'opacity-60 hover:opacity-100'
              : ''
          "
          @click="platformFilter = item.platform"
        >
          <component :is="item.icon" class="size-3.5" :class="item.textClass" aria-hidden="true" />
          <span>{{ item.label }}</span>
          <span class="text-muted-foreground text-[0.6875rem] tabular-nums">
            {{ platformCounts.byPlatform[item.platform] }}
          </span>
        </Button>
      </div>

      <div class="relative sm:w-64 lg:w-72">
        <Search
          class="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          aria-hidden="true"
        />
        <Input
          v-model="query"
          placeholder="Найти по логину или ID"
          aria-label="Найти пользователя"
          class="placeholder:text-muted-foreground/80 h-9 border-white/[0.1] bg-white/[0.03] pr-9 pl-9 focus-visible:border-white/25"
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
    </div>

    <Card
      v-if="isLoading"
      class="divide-y divide-white/[0.07] overflow-hidden border-white/[0.08] bg-white/[0.025] shadow-none"
    >
      <div v-for="n in 6" :key="n" class="flex items-center gap-4 px-4 py-3">
        <Skeleton class="size-9 shrink-0 rounded-full" />
        <div class="flex flex-1 flex-col gap-1.5">
          <Skeleton class="h-4 w-32" />
          <Skeleton class="h-3 w-44" />
        </div>
        <div class="hidden gap-1.5 md:flex">
          <Skeleton class="h-6 w-24 rounded-md" />
          <Skeleton class="h-6 w-20 rounded-md" />
        </div>
        <Skeleton class="hidden h-3.5 w-20 md:block" />
      </div>
    </Card>

    <ErrorRetry v-else-if="error" variant="block" :message="error" @retry="fetchUsers()" />

    <div
      v-else-if="users.length === 0"
      class="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] px-6 py-16 text-center"
    >
      <span
        class="flex size-11 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.04]"
      >
        <Users class="text-muted-foreground size-5" aria-hidden="true" />
      </span>
      <p class="text-muted-foreground text-sm">Пользователей пока нет</p>
    </div>

    <div
      v-else-if="filteredUsers.length === 0"
      class="flex flex-col items-center justify-center gap-4 rounded-xl border border-white/[0.08] bg-white/[0.02] px-6 py-16 text-center"
    >
      <span
        class="flex size-11 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.04]"
      >
        <Search class="text-muted-foreground size-5" aria-hidden="true" />
      </span>
      <p class="text-muted-foreground text-sm">
        <template v-if="query.trim()">Никого не нашли по запросу «{{ query.trim() }}»</template>
        <template v-else>Пользователей с выбранной платформой нет</template>
      </p>
      <Button variant="outline" size="sm" @click="resetFilters">Сбросить фильтры</Button>
    </div>

    <Card v-else class="overflow-hidden border-white/[0.08] bg-white/[0.025] shadow-none">
      <div
        class="text-muted-foreground hidden grid-cols-[minmax(0,1.25fr)_minmax(0,1.55fr)_116px_44px] items-center gap-4 border-b border-white/[0.07] bg-white/[0.02] px-4 py-2.5 text-[0.6875rem] font-medium tracking-wider uppercase md:grid"
      >
        <span>Пользователь</span>
        <span>Платформы</span>
        <span>Регистрация</span>
        <span class="sr-only">Действия</span>
      </div>

      <div class="divide-y divide-white/[0.07]">
        <div
          v-for="user in filteredUsers"
          :key="user.id"
          data-testid="user-card"
          class="relative flex flex-col gap-2.5 px-4 py-3 transition-colors hover:bg-white/[0.04] md:grid md:grid-cols-[minmax(0,1.25fr)_minmax(0,1.55fr)_116px_44px] md:items-center md:gap-4"
        >
          <div class="flex min-w-0 items-center gap-3 pr-10 md:pr-0">
            <UserAvatar
              :profile-image-url="user.profileImageUrl"
              :login="user.login"
              :frame-id="user.avatarFrameId"
              size="size-9"
            />

            <div class="flex min-w-0 flex-1 flex-col gap-0.5">
              <div class="flex min-w-0 items-center gap-2">
                <span class="text-foreground truncate text-sm font-medium" :title="user.login">
                  {{ user.login }}
                </span>
                <span
                  v-if="user.role === UserRole.ADMIN"
                  class="inline-flex shrink-0 items-center rounded-md bg-red-500/15 px-1.5 py-0.5 text-[0.6875rem] font-medium text-red-300"
                >
                  Админ
                </span>
              </div>

              <div class="text-muted-foreground flex min-w-0 items-center gap-1 text-[0.6875rem]">
                <button
                  type="button"
                  class="hover:text-foreground focus-visible:ring-ring -ml-1 inline-flex min-h-7 max-w-full min-w-0 cursor-pointer items-center gap-1 rounded px-1 text-left font-mono transition-colors focus-visible:ring-2 focus-visible:outline-none"
                  :aria-pressed="revealedIds.has(user.id)"
                  :title="revealedIds.has(user.id) ? 'Скрыть ID' : 'Показать ID'"
                  @click="toggleId(user.id)"
                >
                  <span class="text-muted-foreground/70 shrink-0 font-sans">ID</span>
                  <span
                    class="truncate transition-[filter] duration-150"
                    :class="
                      revealedIds.has(user.id)
                        ? 'text-foreground/80 select-all'
                        : 'blur-[3px] select-none hover:blur-[2px]'
                    "
                  >
                    {{ user.id }}
                  </span>
                </button>

                <button
                  type="button"
                  class="text-muted-foreground/70 hover:text-foreground focus-visible:ring-ring inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded transition-colors hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:outline-none"
                  :title="isIdCopied(user.id) ? 'Скопировано' : 'Скопировать ID'"
                  :aria-label="`Скопировать ID пользователя ${user.login}`"
                  @click="copyId(user.id)"
                >
                  <Check
                    v-if="isIdCopied(user.id)"
                    class="text-foreground size-3.5"
                    aria-hidden="true"
                  />
                  <Copy v-else class="size-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-1.5 pl-12 md:pl-0">
            <PlatformBadge
              v-for="account in sortedAccountsByUser[user.id]"
              :key="account.id"
              :account="account"
            />
            <span
              v-if="!sortedAccountsByUser[user.id]?.length"
              class="text-muted-foreground/70 text-xs"
            >
              Нет привязок
            </span>
          </div>

          <div
            class="text-muted-foreground pl-12 text-xs tabular-nums md:pl-0"
            :title="formatStudioFullDate(user.createdAt)"
          >
            <span class="md:hidden">Регистрация: </span>
            {{ formatStudioShortDate(user.createdAt) }}
          </div>

          <div class="absolute top-2.5 right-3 flex justify-end md:static">
            <Button
              variant="ghost"
              size="icon"
              data-testid="user-delete"
              class="text-muted-foreground size-8 shrink-0 hover:bg-red-500/10 hover:text-red-400"
              :aria-label="`Удалить пользователя ${user.login}`"
              title="Удалить пользователя"
              @click="deleteUser(user.id, user.login)"
            >
              <Trash2 class="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    </Card>
  </div>
</template>

<script setup lang="ts">
import { Check, Copy, Search, Trash2 } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import UserAvatar from '@/components/user/UserAvatar.vue'
import { UserRole } from '@/lib/api'
import { PLATFORM_REGISTRY, type PlatformMeta } from '@/lib/platform-registry'
import PlatformBadge from '@/pages/admin/components/PlatformBadge.vue'
import {
  ADMIN_PLATFORM_ORDER,
  computePlatformUserCounts,
  filterAdminUsers,
  formatUserFullDate,
  formatUserShortDate,
  sortUserAccounts,
  type AdminUsersPlatformFilter,
} from '@/pages/admin/composables/admin-users-helpers'
import { useAdminUsers } from '@/pages/admin/composables/use-admin-users'
import { pluralRu } from '@/utils/plural-ru'

const USER_FORMS = ['пользователь', 'пользователя', 'пользователей'] as const
const PLATFORM_FILTERS: readonly PlatformMeta[] = ADMIN_PLATFORM_ORDER.map(
  (platform) => PLATFORM_REGISTRY[platform],
)

const { users, accounts, isLoading, error, fetchUsers, deleteUser } = useAdminUsers()
const query = ref('')
const platformFilter = ref<AdminUsersPlatformFilter>('all')

const revealedIds = ref<Set<string>>(new Set())
const copiedId = ref<string | null>(null)
let copyTimer: ReturnType<typeof setTimeout> | null = null

onMounted(async () => {
  await fetchUsers()
})

onBeforeUnmount(() => {
  if (copyTimer) clearTimeout(copyTimer)
})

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
  filterAdminUsers(users.value, accounts.value, {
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

async function copyId(id: string) {
  try {
    await navigator.clipboard.writeText(id)
    copiedId.value = id
    if (copyTimer) clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      if (copiedId.value === id) copiedId.value = null
    }, 1500)
    toast.success('ID скопирован')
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
        <span v-if="usersCountLabel" class="text-sm tabular-nums text-muted-foreground">
          {{ usersCountLabel }}
        </span>
      </div>
      <p class="text-sm text-muted-foreground">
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
          <span class="text-[0.6875rem] tabular-nums text-muted-foreground">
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
          <span class="text-[0.6875rem] tabular-nums text-muted-foreground">
            {{ platformCounts.byPlatform[item.platform] }}
          </span>
        </Button>
      </div>

      <div class="relative sm:w-64 lg:w-72">
        <Search
          class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          v-model="query"
          type="search"
          placeholder="Найти по логину или ID"
          aria-label="Найти пользователя"
          class="h-9 pl-9"
        />
      </div>
    </div>

    <Card v-if="isLoading" class="divide-y divide-border/60 overflow-hidden">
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

    <Card
      v-else-if="users.length === 0"
      class="flex flex-col items-center justify-center px-6 py-14 text-center text-sm text-muted-foreground"
    >
      Пользователей пока нет
    </Card>

    <Card
      v-else-if="filteredUsers.length === 0"
      class="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center"
    >
      <p class="text-sm text-muted-foreground">
        <template v-if="query.trim()">Никого не нашли по запросу «{{ query.trim() }}»</template>
        <template v-else>Пользователей с выбранной платформой нет</template>
      </p>
      <Button variant="outline" size="sm" @click="resetFilters">Сбросить фильтры</Button>
    </Card>

    <Card v-else class="overflow-hidden">
      <div
        class="hidden grid-cols-[minmax(0,1.25fr)_minmax(0,1.55fr)_116px_44px] items-center gap-4 border-b border-border/80 bg-white/[0.02] px-4 py-2.5 text-[0.6875rem] font-medium uppercase tracking-wider text-muted-foreground md:grid"
      >
        <span>Пользователь</span>
        <span>Платформы</span>
        <span>Регистрация</span>
        <span class="sr-only">Действия</span>
      </div>

      <div class="divide-y divide-border/60">
        <div
          v-for="user in filteredUsers"
          :key="user.id"
          data-testid="user-card"
          class="relative flex flex-col gap-2.5 px-4 py-3 transition-colors hover:bg-white/[0.025] md:grid md:grid-cols-[minmax(0,1.25fr)_minmax(0,1.55fr)_116px_44px] md:items-center md:gap-4"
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
                <span class="truncate text-sm font-medium text-foreground" :title="user.login">
                  {{ user.login }}
                </span>
                <span
                  v-if="user.role === UserRole.ADMIN"
                  class="inline-flex shrink-0 items-center rounded-md bg-red-500/15 px-1.5 py-0.5 text-[0.6875rem] font-medium text-red-300"
                >
                  Админ
                </span>
              </div>

              <div class="flex min-w-0 items-center gap-1 text-[0.6875rem] text-muted-foreground">
                <button
                  type="button"
                  class="inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1 rounded text-left font-mono transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  :aria-pressed="revealedIds.has(user.id)"
                  :title="revealedIds.has(user.id) ? 'Скрыть ID' : 'Показать ID'"
                  @click="toggleId(user.id)"
                >
                  <span class="shrink-0 font-sans text-muted-foreground/70">ID</span>
                  <span
                    class="truncate transition-[filter] duration-150"
                    :class="
                      revealedIds.has(user.id)
                        ? 'select-all text-foreground/80'
                        : 'select-none blur-[3px] hover:blur-[2px]'
                    "
                  >
                    {{ user.id }}
                  </span>
                </button>

                <button
                  type="button"
                  class="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground/70 transition-colors hover:bg-white/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  :title="copiedId === user.id ? 'Скопировано' : 'Скопировать ID'"
                  :aria-label="`Скопировать ID пользователя ${user.login}`"
                  @click="copyId(user.id)"
                >
                  <Check v-if="copiedId === user.id" class="size-3 text-emerald-400" />
                  <Copy v-else class="size-3" />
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
              class="text-xs text-muted-foreground/70"
            >
              Нет привязок
            </span>
          </div>

          <div
            class="pl-12 text-xs tabular-nums text-muted-foreground md:pl-0"
            :title="formatUserFullDate(user.createdAt)"
          >
            <span class="md:hidden">Регистрация: </span>
            {{ formatUserShortDate(user.createdAt) }}
          </div>

          <div class="absolute top-2.5 right-3 flex justify-end md:static">
            <Button
              variant="ghost"
              size="icon"
              data-testid="user-delete"
              class="size-8 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              :aria-label="`Удалить пользователя ${user.login}`"
              title="Удалить пользователя"
              @click="deleteUser(user.id, user.login)"
            >
              <Trash2 class="size-4" />
            </Button>
          </div>
        </div>
      </div>
    </Card>
  </div>
</template>

<script setup lang="ts">
import { Search, Trash2Icon, Tv } from '@lucide/vue'
import { computed, onMounted, ref } from 'vue'
import { TwitchIcon } from 'vue3-simple-icons'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import UserAvatar from '@/components/user/UserAvatar.vue'
import { useAdminUsers } from '@/pages/admin/composables/use-admin-users'
import { pluralRu } from '@/utils/plural-ru'

const USER_FORMS = ['пользователь', 'пользователя', 'пользователей'] as const

const { users, accounts, isLoading, error, fetchUsers, deleteUser } = useAdminUsers()
const query = ref('')

onMounted(async () => {
  await fetchUsers()
})

const filteredUsers = computed(() => {
  const needle = query.value.trim().toLowerCase()
  if (!needle) return users.value

  return users.value.filter((user) => {
    if (user.login.toLowerCase().includes(needle)) return true
    if (user.id.toLowerCase().includes(needle)) return true
    return (accounts.value[user.id] ?? []).some((acc) =>
      acc.platformLogin.toLowerCase().includes(needle),
    )
  })
})

const usersCountLabel = computed(() => {
  if (isLoading.value || error.value) return ''
  const count = users.value.length
  return `${count} ${pluralRu(count, USER_FORMS)}`
})

const revealedIds = ref<Set<string>>(new Set())
function toggleId(id: string) {
  if (revealedIds.value.has(id)) {
    revealedIds.value.delete(id)
  } else {
    revealedIds.value.add(id)
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <header class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div class="flex flex-col gap-1">
        <div class="flex items-baseline gap-2.5">
          <h1 class="text-2xl font-semibold tracking-tight">Пользователи</h1>
          <span v-if="usersCountLabel" class="text-sm text-muted-foreground">
            {{ usersCountLabel }}
          </span>
        </div>
        <p class="text-sm text-muted-foreground">
          Роли, привязанные платформы и управление учётными записями.
        </p>
      </div>

      <div v-if="users.length" class="relative sm:w-64">
        <Search
          class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          v-model="query"
          type="search"
          placeholder="Найти по логину или ID"
          aria-label="Найти пользователя"
          class="pl-9"
        />
      </div>
    </header>

    <div
      v-if="isLoading"
      class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,380px),1fr))] gap-4"
    >
      <Card v-for="n in 6" :key="n">
        <CardContent class="flex items-center gap-4 pt-6">
          <Skeleton class="size-10 shrink-0 rounded-full" />
          <div class="flex flex-1 flex-col gap-2">
            <Skeleton class="h-4 w-32" />
            <Skeleton class="h-3 w-20" />
          </div>
        </CardContent>
      </Card>
    </div>

    <ErrorRetry v-else-if="error" variant="block" :message="error" @retry="fetchUsers()" />

    <div v-else-if="users.length === 0" class="py-16 text-center text-muted-foreground">
      Пользователей пока нет
    </div>

    <div v-else-if="filteredUsers.length === 0" class="py-16 text-center text-muted-foreground">
      Никого не нашли по запросу «{{ query }}»
    </div>

    <div v-else class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,380px),1fr))] gap-4">
      <Card v-for="user in filteredUsers" :key="user.id" data-testid="user-card">
        <CardContent class="flex items-center gap-4 pt-6">
          <UserAvatar
            :profile-image-url="user.profileImageUrl"
            :login="user.login"
            :frame-id="user.avatarFrameId"
            size="size-10"
          />

          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <span class="truncate font-medium">{{ user.login }}</span>
              <Badge :variant="user.role === 'ADMIN' ? 'destructive' : 'default'" class="text-xs">
                {{ user.role }}
              </Badge>
            </div>

            <div class="mt-2 flex flex-wrap gap-1.5">
              <template v-for="account in accounts[user.id]" :key="account.id">
                <Badge variant="secondary" class="gap-1 text-xs">
                  <TwitchIcon v-if="account.platform === 'TWITCH'" class="size-3" />
                  <Tv v-else class="size-3" />
                  {{ account.platformLogin }}
                </Badge>
              </template>
              <span v-if="!accounts[user.id]?.length" class="text-xs text-muted-foreground">
                Нет привязанных аккаунтов
              </span>
            </div>

            <button
              type="button"
              class="mt-2 w-fit cursor-pointer select-none text-xs text-muted-foreground transition-all duration-200"
              :aria-pressed="revealedIds.has(user.id)"
              :title="revealedIds.has(user.id) ? 'Скрыть ID' : 'Показать ID'"
              @click="toggleId(user.id)"
            >
              ID:
              <span :class="revealedIds.has(user.id) ? '' : 'blur-[3px] hover:blur-[2px]'">
                {{ user.id }}
              </span>
            </button>
          </div>

          <Button
            variant="ghost"
            size="icon"
            data-testid="user-delete"
            class="shrink-0 text-muted-foreground hover:text-destructive"
            @click="deleteUser(user.id, user.login)"
          >
            <Trash2Icon class="size-4" />
          </Button>
        </CardContent>
      </Card>
    </div>
  </div>
</template>

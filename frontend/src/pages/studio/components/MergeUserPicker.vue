<script setup lang="ts">
import { SearchIcon, XIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import UserAvatar from '@/components/user/UserAvatar.vue'
import PlatformBadge from '@/pages/studio/components/PlatformBadge.vue'
import { sortUserAccounts } from '@/pages/studio/composables/studio-users-helpers'
import type { UserEntity } from '@/lib/api'
import type { UserAccount } from '@/pages/studio/composables/use-studio-users'

defineProps<{
  label: string
  hint: string
  selected: UserEntity | null
  results: UserEntity[]
  accounts: Record<string, UserAccount[]>
}>()

const emit = defineEmits<{
  select: [id: string]
  clear: []
}>()

const query = defineModel<string>('query', { required: true })
</script>

<template>
  <div class="flex flex-col gap-2">
    <div class="flex items-baseline justify-between gap-2">
      <span class="text-muted-foreground text-xs font-medium tracking-wide uppercase">
        {{ label }}
      </span>
      <span class="text-muted-foreground text-xs">{{ hint }}</span>
    </div>

    <div v-if="selected" class="flex items-center gap-3 rounded-lg border px-3 py-2">
      <UserAvatar
        :profile-image-url="selected.profileImageUrl"
        :login="selected.login"
        :frame-id="selected.avatarFrameId"
        size="size-8"
      />
      <div class="min-w-0 flex-1">
        <div class="truncate text-sm font-medium">{{ selected.login }}</div>
        <div class="mt-1 flex flex-wrap gap-1">
          <PlatformBadge
            v-for="account in sortUserAccounts(accounts[selected.id])"
            :key="account.id"
            :account="account"
          />
          <span v-if="!accounts[selected.id]?.length" class="text-muted-foreground text-xs">
            Нет привязок
          </span>
        </div>
      </div>
      <Button
        variant="ghost"
        size="icon"
        class="text-muted-foreground size-7 shrink-0"
        title="Убрать"
        @click="emit('clear')"
      >
        <XIcon class="size-3.5" />
      </Button>
    </div>

    <template v-else>
      <div class="relative">
        <SearchIcon
          class="text-muted-foreground absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2"
        />
        <Input
          v-model="query"
          placeholder="Поиск: логин, ID или привязанный аккаунт"
          class="h-9 pl-8"
        />
      </div>
      <div class="max-h-56 overflow-y-auto rounded-lg border">
        <div v-if="!results.length" class="text-muted-foreground px-3 py-3 text-sm">
          Никого не найдено
        </div>
        <button
          v-for="user in results"
          :key="user.id"
          type="button"
          class="hover:bg-accent flex w-full items-center gap-3 px-3 py-2 text-left transition-colors"
          @click="emit('select', user.id)"
        >
          <UserAvatar
            :profile-image-url="user.profileImageUrl"
            :login="user.login"
            :frame-id="user.avatarFrameId"
            size="size-8"
          />
          <span class="min-w-0 flex-1">
            <span class="flex items-center gap-1.5">
              <span class="truncate text-sm font-medium">{{ user.login }}</span>
              <span
                v-if="user.role === 'ADMIN'"
                class="text-destructive text-[0.625rem] font-semibold uppercase"
              >
                admin
              </span>
            </span>
            <span class="mt-1 flex flex-wrap gap-1">
              <PlatformBadge
                v-for="account in sortUserAccounts(accounts[user.id])"
                :key="account.id"
                :account="account"
              />
              <span v-if="!accounts[user.id]?.length" class="text-muted-foreground text-xs">
                Нет привязок
              </span>
            </span>
          </span>
        </button>
      </div>
    </template>
  </div>
</template>

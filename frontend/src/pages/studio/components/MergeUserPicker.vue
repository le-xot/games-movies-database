<script setup lang="ts">
import { SearchIcon, XIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import UserAvatar from '@/components/user/UserAvatar.vue'
import { UserRole, type UserEntity } from '@/lib/api'
import PlatformBadge from '@/pages/studio/components/PlatformBadge.vue'
import { sortUserAccounts } from '@/pages/studio/composables/studio-users-helpers'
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

    <div
      v-if="selected"
      class="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 py-2.5"
    >
      <UserAvatar
        :profile-image-url="selected.profileImageUrl"
        :login="selected.login"
        :frame-id="selected.avatarFrameId"
        size="size-8"
      />
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-1.5">
          <span class="truncate text-sm font-medium">{{ selected.login }}</span>
          <span
            v-if="selected.role === UserRole.ADMIN"
            class="inline-flex shrink-0 items-center rounded-md bg-red-500/15 px-1.5 py-0.5 text-[0.6875rem] font-medium text-red-300"
          >
            Админ
          </span>
        </div>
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
        class="text-muted-foreground hover:text-foreground size-8 shrink-0"
        title="Убрать"
        :aria-label="`Убрать выбранный: ${label}`"
        @click="emit('clear')"
      >
        <XIcon class="size-4" aria-hidden="true" />
      </Button>
    </div>

    <template v-else>
      <div class="relative">
        <SearchIcon
          class="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          aria-hidden="true"
        />
        <Input
          v-model="query"
          placeholder="Поиск: логин, ID или привязанный аккаунт"
          :aria-label="`Найти: ${label}`"
          class="placeholder:text-muted-foreground/80 h-9 border-white/[0.1] bg-white/[0.03] pr-9 pl-9 focus-visible:border-white/25"
        />
        <button
          v-if="query.length > 0"
          type="button"
          aria-label="Очистить поиск"
          class="text-muted-foreground hover:text-foreground focus-visible:ring-ring focus-visible:text-foreground absolute inset-y-0 end-0 flex cursor-pointer items-center justify-center rounded-md px-2.5 transition-colors focus-visible:ring-2 focus-visible:outline-none"
          @click="query = ''"
        >
          <XIcon class="size-4" aria-hidden="true" />
        </button>
      </div>
      <div
        class="max-h-56 divide-y divide-white/[0.07] overflow-y-auto rounded-xl border border-white/[0.08] bg-white/[0.025]"
      >
        <div v-if="!results.length" class="text-muted-foreground px-3 py-4 text-center text-sm">
          Никого не найдено
        </div>
        <button
          v-for="user in results"
          :key="user.id"
          type="button"
          class="focus-visible:ring-ring flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-white/[0.04] focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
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
                v-if="user.role === UserRole.ADMIN"
                class="inline-flex shrink-0 items-center rounded-md bg-red-500/15 px-1.5 py-0.5 text-[0.6875rem] font-medium text-red-300"
              >
                Админ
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

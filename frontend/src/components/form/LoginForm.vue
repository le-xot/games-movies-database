<script setup lang="ts">
import { CircleUserRound } from '@lucide/vue'
import { storeToRefs } from 'pinia'
import { Button } from '@/components/ui/button'
import UserAvatar from '@/components/user/UserAvatar.vue'
import { useAccountDialog } from '@/stores/use-account-dialog'
import { useLoginDialog } from '@/stores/use-login-dialog'
import { useUser } from '@/stores/use-user'

const userStore = useUser()
const loginDialog = useLoginDialog()
const accountDialog = useAccountDialog()
const { user, isInitialized } = storeToRefs(userStore)
</script>

<template>
  <div v-if="!isInitialized" class="flex h-9 items-center gap-2 px-1">
    <span class="hidden h-3.5 w-16 animate-pulse rounded bg-secondary sm:block" />
    <span class="size-7 animate-pulse rounded-full bg-secondary" />
  </div>

  <Button
    v-else-if="user"
    variant="ghost"
    class="h-9 gap-2 px-2 hover:bg-white/[0.08]"
    @click="accountDialog.open()"
  >
    <UserAvatar
      :profile-image-url="user.profileImageUrl"
      :login="user.login"
      :frame-id="user.avatarFrameId"
      size="size-7"
    />
    <span class="hidden max-w-28 truncate text-sm font-medium sm:inline">{{ user.login }}</span>
  </Button>

  <Button v-else size="sm" class="h-8 gap-1.5 px-3" @click="loginDialog.open()">
    <CircleUserRound class="size-4 shrink-0" />
    <span>Войти</span>
  </Button>
</template>

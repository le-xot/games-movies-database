<script setup lang="ts">
import { Loader2, Shield, Tv } from '@lucide/vue'
import { ref } from 'vue'
import { toast } from 'vue-sonner'
import { TelegramIcon, TwitchIcon } from 'vue3-simple-icons'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Separator } from '@/components/ui/separator'
import { assertOk } from '@/lib/api'
import { STORAGE_KEYS } from '@/lib/storage-keys'
import { useApi } from '@/stores/use-api'
import { useLoginDialog } from '@/stores/use-login-dialog'
import { useUser } from '@/stores/use-user'
import { parseApiError } from '@/utils/api-error'

type LoginPlatform = 'twitch' | 'kick' | 'telegram' | 'dev'

const isDev = import.meta.env.DEV
const loginDialog = useLoginDialog()
const userStore = useUser()
const api = useApi()
const loadingPlatform = ref<LoginPlatform | null>(null)

function handleLogin(platform: Exclude<LoginPlatform, 'dev'>) {
  localStorage.setItem(STORAGE_KEYS.loginReturnUrl, window.location.pathname)
  loadingPlatform.value = platform
  window.location.href = `${window.location.origin}/api/auth/${platform}`
}

async function handleDevLogin() {
  loadingPlatform.value = 'dev'
  try {
    await assertOk(api.auth.dev.post())
    await userStore.refetchUser()
    loginDialog.close()
  } catch (err) {
    toast.error('Не удалось войти', {
      description: await parseApiError(err, 'Ошибка dev-входа'),
    })
  } finally {
    loadingPlatform.value = null
  }
}
</script>

<template>
  <Dialog v-model:open="loginDialog.isOpen">
    <DialogContent class="sm:max-w-sm">
      <DialogHeader>
        <DialogTitle>Вход</DialogTitle>
        <DialogDescription>Выбери сервис, через который хочешь войти</DialogDescription>
      </DialogHeader>

      <div class="flex flex-col gap-2">
        <Button
          variant="secondary"
          class="w-full justify-start gap-2"
          :disabled="loadingPlatform !== null"
          @click="handleLogin('twitch')"
        >
          <Loader2 v-if="loadingPlatform === 'twitch'" class="animate-spin" />
          <TwitchIcon v-else class="size-4" />
          Twitch
        </Button>
        <Button
          variant="secondary"
          class="w-full justify-start gap-2"
          :disabled="loadingPlatform !== null"
          @click="handleLogin('kick')"
        >
          <Loader2 v-if="loadingPlatform === 'kick'" class="animate-spin" />
          <Tv v-else class="size-4" />
          Kick
        </Button>
        <Button
          variant="secondary"
          class="w-full justify-start gap-2"
          :disabled="loadingPlatform !== null"
          @click="handleLogin('telegram')"
        >
          <Loader2 v-if="loadingPlatform === 'telegram'" class="animate-spin" />
          <TelegramIcon v-else class="size-4" />
          Telegram
        </Button>

        <template v-if="isDev">
          <Separator class="my-1" />
          <Button
            variant="outline"
            class="w-full justify-start gap-2"
            data-testid="dev-login-btn"
            :disabled="loadingPlatform !== null"
            @click="handleDevLogin"
          >
            <Loader2 v-if="loadingPlatform === 'dev'" class="size-4 animate-spin" />
            <Shield v-else class="size-4" />
            Войти как админ (dev)
          </Button>
        </template>
      </div>
    </DialogContent>
  </Dialog>
</template>

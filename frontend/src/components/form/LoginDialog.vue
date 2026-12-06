<script setup lang="ts">
import { ChevronRight, Loader2, Shield } from '@lucide/vue'
import { ref } from 'vue'
import { toast } from 'vue-sonner'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { assertOk } from '@/lib/api'
import { LOGIN_PLATFORMS, type PlatformSlug } from '@/lib/platform-registry'
import { STORAGE_KEYS } from '@/lib/storage-keys'
import { useApi } from '@/stores/use-api'
import { useLoginDialog } from '@/stores/use-login-dialog'
import { useUser } from '@/stores/use-user'
import { parseApiError } from '@/utils/api-error'

type LoginPlatform = PlatformSlug | 'dev'

const isDev = import.meta.env.DEV
const loginDialog = useLoginDialog()
const userStore = useUser()
const api = useApi()
const loadingPlatform = ref<LoginPlatform | null>(null)

function handleLogin(platform: PlatformSlug) {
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
    <DialogContent
      class="w-[calc(100vw-2rem)] gap-0 overflow-hidden rounded-xl border border-white/[0.1] bg-background p-0 shadow-2xl sm:max-w-[23.75rem]"
    >
      <div class="border-b border-white/[0.08] bg-black px-5 py-4 pr-12">
        <DialogTitle class="text-sm font-semibold tracking-tight text-foreground">Вход</DialogTitle>
        <DialogDescription class="mt-0.5 text-xs text-muted-foreground">
          Выбери сервис, через который хочешь войти
        </DialogDescription>
      </div>

      <div class="flex flex-col gap-2 p-5">
        <button
          v-for="item in LOGIN_PLATFORMS"
          :key="item.slug"
          type="button"
          :disabled="loadingPlatform !== null"
          class="group flex h-11 w-full cursor-pointer items-center gap-3 rounded-lg border border-white/[0.08] bg-white/[0.02] px-3 text-left transition-colors hover:border-white/[0.18] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-60"
          @click="handleLogin(item.slug)"
        >
          <span
            class="flex size-7 shrink-0 items-center justify-center rounded-md"
            :class="item.badgeClass"
            aria-hidden="true"
          >
            <Loader2 v-if="loadingPlatform === item.slug" class="size-3.5 animate-spin" />
            <component :is="item.icon" v-else :class="item.iconClass" />
          </span>
          <span class="text-sm font-medium text-foreground">{{ item.label }}</span>
          <ChevronRight
            class="ml-auto size-4 text-muted-foreground/50 transition-colors group-hover:text-muted-foreground"
            aria-hidden="true"
          />
        </button>

        <template v-if="isDev">
          <div class="my-1 h-px bg-white/[0.08]" />
          <button
            type="button"
            data-testid="dev-login-btn"
            :disabled="loadingPlatform !== null"
            class="group flex h-10 w-full cursor-pointer items-center gap-3 rounded-lg border border-dashed border-white/[0.12] bg-transparent px-3 text-left transition-colors hover:border-white/25 hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-60"
            @click="handleDevLogin"
          >
            <span
              class="flex size-7 shrink-0 items-center justify-center rounded-md bg-white/[0.06] text-muted-foreground"
              aria-hidden="true"
            >
              <Loader2 v-if="loadingPlatform === 'dev'" class="size-3.5 animate-spin" />
              <Shield v-else class="size-3.5" />
            </span>
            <span class="text-xs font-medium text-muted-foreground group-hover:text-foreground">
              Войти как админ (dev)
            </span>
          </button>
        </template>
      </div>
    </DialogContent>
  </Dialog>
</template>

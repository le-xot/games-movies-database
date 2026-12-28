<script setup lang="ts">
import { Loader2 } from '@lucide/vue'
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { STORAGE_KEYS } from '@/lib/storage-keys'
import { ROUTER_PATHS } from '@/router/router-paths'
import { ACCOUNT_DIALOG_ON_LOAD_KEY } from '@/stores/use-account-dialog'
import { ACCOUNT_MERGE_ON_LOAD_KEY, resolveMergeReturnUrl } from '@/stores/use-account-merge-dialog'
import { useUser } from '@/stores/use-user'

const ACCESS_DENIED_MESSAGE = 'Авторизация через Telegram отменена'

const TELEGRAM_ERROR_MESSAGES: Record<string, string> = {
  access_denied: ACCESS_DENIED_MESSAGE,
  admin_merge_forbidden: 'Объединение аккаунта администратора доступно только в Студии',
  already_linked: 'Этот Telegram-аккаунт уже привязан к вашему профилю',
  service_unavailable: 'Временно не удалось подготовить объединение аккаунтов, попробуйте позже',
}

const userApi = useUser()
const router = useRouter()
const route = useRoute()

const error = ref('')
const isLoading = ref(true)
const fallbackReturnUrl = ref<string>(ROUTER_PATHS.dbSuggestion)

onMounted(async () => {
  const storedReturnUrl = localStorage.getItem(STORAGE_KEYS.loginReturnUrl)
  fallbackReturnUrl.value = resolveMergeReturnUrl(storedReturnUrl)

  const errorParam = route.query.error
  const mode = route.query.mode

  if (typeof errorParam === 'string' && errorParam) {
    sessionStorage.removeItem(ACCOUNT_DIALOG_ON_LOAD_KEY)
    localStorage.removeItem(STORAGE_KEYS.loginReturnUrl)
    isLoading.value = false
    error.value =
      TELEGRAM_ERROR_MESSAGES[errorParam] ??
      (errorParam.includes('access_denied')
        ? ACCESS_DENIED_MESSAGE
        : 'Не удалось завершить авторизацию через Telegram')
    return
  }

  try {
    const returnUrl = storedReturnUrl || ROUTER_PATHS.db
    localStorage.removeItem(STORAGE_KEYS.loginReturnUrl)

    if (mode === 'merge') {
      sessionStorage.removeItem(ACCOUNT_DIALOG_ON_LOAD_KEY)
      sessionStorage.setItem(ACCOUNT_MERGE_ON_LOAD_KEY, '1')
      await router.push(resolveMergeReturnUrl(storedReturnUrl))
      return
    }

    if (mode === 'link') {
      await router.push(returnUrl)
      toast.success('Аккаунт привязан', { description: 'Telegram привязан к профилю' })
    } else {
      await userApi.refetchUser()
      await router.push(returnUrl)
      toast.success('Вход выполнен', { description: 'Вы вошли через Telegram' })
    }
  } catch (e) {
    sessionStorage.removeItem(ACCOUNT_DIALOG_ON_LOAD_KEY)
    localStorage.removeItem(STORAGE_KEYS.loginReturnUrl)
    error.value = e instanceof Error ? e.message : 'Ошибка авторизации'
  } finally {
    isLoading.value = false
  }
})
</script>

<template>
  <div v-if="isLoading" class="flex h-screen items-center justify-center">
    <Loader2 class="text-muted-foreground size-8 animate-spin" />
  </div>
  <div v-else-if="error" class="flex h-screen items-center justify-center px-4">
    <div
      class="bg-background flex max-w-md flex-col items-center gap-4 rounded-xl border border-white/[0.1] p-6 text-center"
    >
      <p class="text-foreground text-sm">{{ error }}</p>
      <Button variant="secondary" size="sm" @click="router.push(fallbackReturnUrl)">
        Вернуться
      </Button>
    </div>
  </div>
</template>

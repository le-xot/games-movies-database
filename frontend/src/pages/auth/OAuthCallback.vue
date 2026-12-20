<script setup lang="ts">
import { Loader2 } from '@lucide/vue'
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { assertOk } from '@/lib/api'
import { STORAGE_KEYS } from '@/lib/storage-keys'
import { ROUTER_PATHS } from '@/router/router-paths'
import { useApi } from '@/stores/use-api'
import { useUser } from '@/stores/use-user'
import { parseApiError } from '@/utils/api-error'

interface ProviderConfig {
  cookieName: string
  name: string
  link: (code: string, state: string) => Promise<unknown>
  login: (code: string, state: string) => Promise<unknown>
}

const api = useApi()
const userApi = useUser()
const route = useRoute()
const router = useRouter()

const providers: Record<'twitch' | 'kick' | 'github', ProviderConfig> = {
  twitch: {
    cookieName: 'twitch_linking',
    name: 'Twitch',
    link: (code, state) => assertOk(api.auth.twitch.link.post({ code, state })),
    login: (code, state) => userApi.userLogin({ code, state }),
  },
  kick: {
    cookieName: 'kick_linking',
    name: 'Kick',
    link: (code, state) => assertOk(api.auth.kick.link.post({ code, state })),
    login: async (code, state) => {
      await assertOk(api.auth.kick.callback.post({ code, state }))
      await userApi.refetchUser()
    },
  },
  github: {
    cookieName: 'github_linking',
    name: 'GitHub',
    link: (code, state) => assertOk(api.auth.github.link.post({ code, state })),
    login: async (code, state) => {
      await assertOk(api.auth.github.callback.post({ code, state }))
      await userApi.refetchUser()
    },
  },
}

const error = ref('')
const isLoading = ref(true)

function getCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))
  return match ? decodeURIComponent(match[1]) : null
}

function deleteCookie(name: string) {
  document.cookie = `${name}=; max-age=0; path=/`
}

onMounted(async () => {
  const providerKey = route.meta.provider
  const provider = providerKey ? providers[providerKey] : undefined
  if (!provider) {
    isLoading.value = false
    error.value = 'Неизвестный провайдер авторизации'
    return
  }

  const isLinking = getCookie(provider.cookieName) === '1'
  deleteCookie(provider.cookieName)

  const url = new URL(window.location.href)
  const loginError = url.searchParams.get('error')
  if (loginError) {
    isLoading.value = false
    error.value =
      loginError === 'access_denied'
        ? 'Авторизация отменена пользователем'
        : 'Не удалось завершить авторизацию'
    return
  }

  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')
  if (!code || !state) {
    isLoading.value = false
    error.value = 'Incorrect code'
    return
  }

  const returnUrl = localStorage.getItem(STORAGE_KEYS.loginReturnUrl) || ROUTER_PATHS.db

  try {
    if (isLinking) {
      await provider.link(code, state)
      localStorage.removeItem(STORAGE_KEYS.loginReturnUrl)
      await router.push(returnUrl)
      toast.success('Аккаунт привязан', { description: `${provider.name} привязан к профилю` })
    } else {
      await provider.login(code, state)
      localStorage.removeItem(STORAGE_KEYS.loginReturnUrl)
      await router.push(returnUrl)
      toast.success('Вход выполнен', { description: `Вы вошли через ${provider.name}` })
    }
  } catch (e) {
    error.value = await parseApiError(
      e,
      isLinking
        ? `Не удалось привязать ${provider.name}`
        : `Ошибка авторизации через ${provider.name}`,
    )
  } finally {
    isLoading.value = false
  }
})
</script>

<template>
  <div v-if="isLoading" class="flex h-screen items-center justify-center">
    <Loader2 class="size-8 animate-spin text-muted-foreground" />
  </div>
  <div v-else-if="error" class="flex h-screen items-center justify-center bg-zinc-800">
    {{ error }}
  </div>
</template>

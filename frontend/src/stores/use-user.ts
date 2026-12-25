import { useMutation, useQuery } from '@pinia/colada'
import { acceptHMRUpdate, defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { USER_QUERY_KEY } from '@/composables/query-keys'
import { assertOk, unwrap, UserRole } from '@/lib/api'
import { useApi } from '@/stores/use-api'

/** Сколько ждём /me до первого рендера (и в guard роутера). */
export const AUTH_BOOT_TIMEOUT_MS = 1500

export const useUser = defineStore('global/use-user', () => {
  const api = useApi()
  const isInitialized = ref(false)

  const {
    isLoading,
    isPending,
    status: queryStatus,
    data: user,
    refetch: refetchUser,
  } = useQuery({
    key: [USER_QUERY_KEY],
    query: async () => {
      const result = await api.auth.me.get()
      if (result.status === 401) return null
      return await unwrap(Promise.resolve(result))
    },
  })

  // Первая попытка /me завершилась (в том числе 401) — дальше `user === null` значит именно «гость».
  watch(
    queryStatus,
    (status) => {
      if (status !== 'pending') isInitialized.value = true
    },
    { immediate: true },
  )

  const isLoggedIn = computed(() => !!user.value)
  const isRealAdmin = computed(() => user.value?.role === UserRole.ADMIN)
  const isAdmin = isRealAdmin
  const currentUserId = computed(() => user.value?.id)

  /** Резолвится, когда текущий запрос /me закончился (успех, гость или таймаут). */
  const whenQuerySettled = (timeoutMs = AUTH_BOOT_TIMEOUT_MS) =>
    new Promise<void>((resolve) => {
      if (!isLoading.value) {
        resolve()
        return
      }

      let stop = () => {}
      const finish = () => {
        stop()
        clearTimeout(timer)
        resolve()
      }
      const timer = setTimeout(finish, timeoutMs)
      stop = watch(isLoading, (loading) => {
        if (!loading) finish()
      })
    })

  const fetchUser = async () => {
    try {
      // useQuery стартует загрузку сам при создании стора — не дёргаем /me вторым запросом.
      if (isLoading.value) await whenQuerySettled()
      else await refetchUser()
    } finally {
      isInitialized.value = true
    }
    return user.value
  }

  const { mutateAsync: userLogin } = useMutation({
    key: [USER_QUERY_KEY, 'login'],
    mutation: (input: { code: string; state: string }) => {
      return assertOk(api.auth.twitch.callback.post(input))
    },
    onSuccess: () => refetchUser(),
  })

  const { mutateAsync: userLogout } = useMutation({
    key: [USER_QUERY_KEY, 'logout'],
    mutation: async () => {
      return await assertOk(api.auth.logout.post())
    },
    onSuccess: () => refetchUser(),
  })

  return {
    isLoading,
    isPending,
    user,
    isLoggedIn,
    isAdmin,
    isRealAdmin,
    isInitialized,
    currentUserId,
    fetchUser,
    whenQuerySettled,
    userLogin,
    userLogout,
    refetchUser,
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useUser, import.meta.hot))
}

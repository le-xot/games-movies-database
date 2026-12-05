import { useQuery } from '@pinia/colada'
import { acceptHMRUpdate, defineStore } from 'pinia'
import { computed } from 'vue'
import { OWNER_QUERY_KEY } from '@/composables/query-keys'
import { useApi } from '@/stores/use-api'
import { useUser } from '@/stores/use-user'
import type { OwnerProfile } from '@/lib/api'

/**
 * Публичный профиль владельца сайта (админа) для блока авторской оценки в карточках.
 *
 * Когда сам админ залогинен, берём данные напрямую из `useUser()`, чтобы смена
 * аватара, рамки или логина сразу отражалась в карточках без ожидания сокета.
 */
export const useOwner = defineStore('global/use-owner', () => {
  const api = useApi()
  const userStore = useUser()

  const { data: queriedOwner } = useQuery({
    key: [OWNER_QUERY_KEY],
    query: async () => {
      try {
        const { data } = await api.users.owner.get()
        return data?.owner ?? null
      } catch {
        return null
      }
    },
  })

  const owner = computed<OwnerProfile | null>(() => {
    if (userStore.isRealAdmin && userStore.user) {
      return {
        login: userStore.user.login,
        profileImageUrl: userStore.user.profileImageUrl,
        avatarFrameId: userStore.user.avatarFrameId,
      }
    }
    return queriedOwner.value ?? null
  })

  return { owner }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useOwner, import.meta.hot))
}

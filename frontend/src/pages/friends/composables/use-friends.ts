import { defineQuery, useQuery } from '@pinia/colada'
import { computed, reactive, ref } from 'vue'
import { FRIENDS_QUERY_KEY } from '@/composables/query-keys'
import { unwrap } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { parseApiError } from '@/utils/api-error'
import type { FriendsMemberEntity } from '@/lib/api'

export const useFriends = defineQuery(() => {
  const api = useApi()
  const error = ref<string | null>(null)

  const {
    data: members,
    isLoading,
    refetch,
  } = useQuery<FriendsMemberEntity[]>({
    key: [FRIENDS_QUERY_KEY],
    placeholderData: (previous) => previous,
    query: async () => {
      error.value = null
      try {
        const data = await unwrap(api.ratings.friends.get())
        return data.members
      } catch (err) {
        error.value = await parseApiError(err, 'Не удалось загрузить список друзей')
        throw err
      }
    },
  })

  const items = computed(() => members.value ?? [])

  return reactive({ items, members, isLoading, error, refetch })
})

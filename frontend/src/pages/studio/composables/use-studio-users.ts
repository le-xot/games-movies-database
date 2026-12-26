import { useMutation, useQuery, useQueryCache } from '@pinia/colada'
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { STUDIO_USERS_QUERY_KEY } from '@/composables/query-keys'
import { assertOk, unwrap, type UserAccountEntity, type UserEntity } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { useConfirmDialog } from '@/stores/use-confirm-dialog'
import { parseApiError } from '@/utils/api-error'

/** Account row shape shared with the generated API client. */
export type UserAccount = UserAccountEntity

export function useStudioUsers() {
  const api = useApi()
  const dialog = useConfirmDialog()
  const queryCache = useQueryCache()

  const errorMessage = ref<string | null>(null)

  const {
    data,
    isLoading: isQueryLoading,
    error: queryError,
    refetch,
  } = useQuery({
    key: [STUDIO_USERS_QUERY_KEY],
    placeholderData: (previous) => previous,
    query: () => unwrap(api.users.get()),
  })

  watch(
    queryError,
    async (err) => {
      if (!err) {
        errorMessage.value = null
        return
      }
      console.error('Failed to fetch users:', err)
      const message = await parseApiError(err, 'Не удалось загрузить пользователей')
      if (queryError.value === err) {
        errorMessage.value = message
      }
    },
    { immediate: true },
  )

  const { mutateAsync: removeUser } = useMutation({
    mutation: (userId: string) => assertOk(api.users({ id: userId }).delete()),
    onSuccess: async () => {
      await queryCache.invalidateQueries({ key: [STUDIO_USERS_QUERY_KEY] })
    },
  })

  const users = computed<UserEntity[]>(() => data.value ?? [])
  const accounts = computed<Record<string, UserAccount[]>>(() =>
    Object.fromEntries((data.value ?? []).map((user) => [user.id, user.accounts])),
  )
  const isLoading = computed(() => isQueryLoading.value && !data.value)
  const error = computed(() => (data.value ? null : errorMessage.value))

  async function fetchUsers() {
    await refetch()
  }

  function deleteUser(userId: string, username: string) {
    dialog.openConfirm({
      title: 'Удалить пользователя?',
      description: `Вы уверены, что хотите удалить пользователя ${username}?`,
      destructive: true,
      onConfirm: async () => {
        try {
          await removeUser(userId)
        } catch (err) {
          console.error('Не удалось удалить пользователя:', err)
          toast.error(await parseApiError(err, 'Не удалось удалить пользователя'))
          throw err
        }
      },
    })
  }

  return { users, accounts, isLoading, error, fetchUsers, deleteUser }
}

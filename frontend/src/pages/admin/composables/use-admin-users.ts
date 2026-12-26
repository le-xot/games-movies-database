import { ref } from 'vue'
import { toast } from 'vue-sonner'
import { assertOk, unwrap } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { useConfirmDialog } from '@/stores/use-confirm-dialog'
import type { UserAccountEntity, UserEntity } from '@/lib/api'

/** Account row shape shared with the generated API client. */
export type UserAccount = UserAccountEntity

export function useAdminUsers() {
  const api = useApi()
  const dialog = useConfirmDialog()
  const users = ref<UserEntity[]>([])
  const accounts = ref<Record<string, UserAccount[]>>({})
  const isLoading = ref(true)
  const error = ref<string | null>(null)

  async function fetchUsers() {
    isLoading.value = true
    error.value = null
    try {
      const data = await unwrap(api.users.get())
      users.value = data
      accounts.value = Object.fromEntries(data.map((user) => [user.id, user.accounts]))
    } catch (err) {
      console.error('Failed to fetch users:', err)
      error.value = 'Не удалось загрузить пользователей'
    } finally {
      isLoading.value = false
    }
  }

  function deleteUser(userId: string, username: string) {
    dialog.openConfirm({
      title: 'Удалить пользователя?',
      description: `Вы уверены, что хотите удалить пользователя ${username}?`,
      destructive: true,
      onConfirm: async () => {
        try {
          await assertOk(api.users({ id: userId }).delete())
          await fetchUsers()
        } catch (err) {
          console.error('Не удалось удалить пользователя:', err)
          toast.error('Не удалось удалить пользователя')
          throw err
        }
      },
    })
  }

  return { users, accounts, isLoading, error, fetchUsers, deleteUser }
}

import { defineQuery, useMutation, useQuery } from '@pinia/colada'
import { reactive, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { SUGGESTION_QUERY_KEY } from '@/composables/query-keys'
import { RecordStatus, RecordType, unwrap } from '@/lib/api'
import { assertOk } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { useNewRecords } from '@/stores/use-new-records'
import { parseApiError } from '@/utils/api-error'
import type { RecordEntity } from '@/lib/api'

export const useSuggestion = defineQuery(() => {
  const api = useApi()
  const error = ref<string | null>(null)
  const newRecords = useNewRecords()

  const {
    data: suggestions,
    isLoading,
    refetch: refetchSuggestions,
  } = useQuery<RecordEntity[]>({
    key: [SUGGESTION_QUERY_KEY],
    // Фоновые обновления (WS/refetch) не должны гасить уже отрисованный список.
    placeholderData: (previous) => previous,
    query: async () => {
      try {
        error.value = null
        const data = await unwrap(api.suggestions.get())
        return data
      } catch (err) {
        error.value = await parseApiError(err, 'Не удалось загрузить советы')
        throw err
      }
    },
  })

  watch(
    () => suggestions.value,
    (newData) => {
      if (newData) {
        const currentIds = newData.map((record) => record.id)
        newRecords.cleanupViewedRecords(currentIds)
      }
    },
    { immediate: true },
  )

  const { mutateAsync: submitSuggestion } = useMutation({
    key: [SUGGESTION_QUERY_KEY, 'submit'],
    mutation: (link: string) => assertOk(api.suggestions.post({ link })),
  })

  const { mutateAsync: patchSuggestion } = useMutation({
    key: [SUGGESTION_QUERY_KEY, 'reject'],
    mutation: (id: number) =>
      assertOk(
        api.records({ id }).patch({
          status: RecordStatus.NOTINTERESTED,
          type: RecordType.WRITTEN,
        }),
      ),
  })

  const { mutateAsync: deleteSuggestion } = useMutation({
    key: [SUGGESTION_QUERY_KEY, 'delete'],
    mutation: (id: number) => assertOk(api.records({ id }).delete()),
  })

  const { mutateAsync: approveSuggestion } = useMutation({
    key: [SUGGESTION_QUERY_KEY, 'approve'],
    mutation: (id: number) => assertOk(api.records({ id }).patch({ type: RecordType.WRITTEN })),
  })

  const { mutateAsync: deleteOwnSuggestion } = useMutation({
    key: [SUGGESTION_QUERY_KEY, 'delete-own'],
    mutation: (id: number) => assertOk(api.suggestions({ id }).delete()),
  })

  async function handlePatchSuggestion(id: number) {
    try {
      await patchSuggestion(id)
      toast('Успешно', { description: 'Совет отмечен как не интересный' })
    } catch (err) {
      toast.error('Ошибка', { description: await parseApiError(err, 'Не удалось удалить совет') })
    }
  }

  async function handleDeleteSuggestion(id: number) {
    try {
      await deleteSuggestion(id)
      toast('Успешно', { description: 'Совет удален' })
    } catch (err) {
      toast.error('Ошибка', { description: await parseApiError(err, 'Не удалось удалить совет') })
    }
  }

  async function handleDeleteOwnSuggestion(id: number) {
    try {
      await deleteOwnSuggestion(id)
      toast('Успешно', { description: 'Совет удален' })
    } catch (err) {
      toast.error('Ошибка', { description: await parseApiError(err, 'Не удалось удалить совет') })
    }
  }

  async function handleApproveSuggestion(id: number) {
    try {
      await approveSuggestion(id)
      toast('Успешно', { description: 'Совет одобрен' })
    } catch (err) {
      toast.error('Ошибка', { description: await parseApiError(err, 'Не удалось одобрить совет') })
    }
  }

  return reactive({
    error,
    suggestions,
    isLoading,
    refetchSuggestions,
    submitSuggestion,
    handlePatchSuggestion,
    handleDeleteSuggestion,
    handleDeleteOwnSuggestion,
    handleApproveSuggestion,
  })
})

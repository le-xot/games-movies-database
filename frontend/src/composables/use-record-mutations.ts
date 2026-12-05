import { useQueryCache } from '@pinia/colada'
import { toast } from 'vue-sonner'
import {
  RECORDS_QUERY_KEYS,
  STATS_QUERY_KEY,
  STUDIO_RECORDS_QUERY_KEY,
  SUGGESTION_QUERY_KEY,
  USER_RATINGS_QUERY_KEY,
} from '@/composables/query-keys'
import {
  assertOk,
  RecordType,
  unwrap,
  type RecordEntity,
  type RecordStatus,
  type RecordUpdateDTO,
} from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { useRecordEditor } from '@/stores/use-record-editor'
import { parseApiError } from '@/utils/api-error'

export function useRecordMutations() {
  const api = useApi()
  const queryCache = useQueryCache()
  const recordEditor = useRecordEditor()

  function invalidateRecordCaches() {
    for (const key of Object.values(RECORDS_QUERY_KEYS)) {
      void queryCache.invalidateQueries({ key: [key] })
    }
    void queryCache.invalidateQueries({ key: [STATS_QUERY_KEY] })
    void queryCache.invalidateQueries({ key: [SUGGESTION_QUERY_KEY] })
    void queryCache.invalidateQueries({ key: [USER_RATINGS_QUERY_KEY] })
    void queryCache.invalidateQueries({ key: [STUDIO_RECORDS_QUERY_KEY] })
  }

  async function createFromLink(link: string, status?: RecordStatus): Promise<RecordEntity | null> {
    try {
      const created = await unwrap(
        api.records.link.post({
          link: link.trim(),
          ...(status ? { status } : {}),
          type: RecordType.WRITTEN,
        }),
      )
      invalidateRecordCaches()
      toast('Запись добавлена', { description: created.title })
      return created
    } catch (err) {
      toast.error('Не удалось добавить запись', {
        description: await parseApiError(err, 'Проверь ссылку и попробуй ещё раз'),
      })
      return null
    }
  }

  async function updateRecord(
    id: number,
    data: RecordUpdateDTO,
    optimisticBase?: RecordEntity,
  ): Promise<RecordEntity | null> {
    if (optimisticBase) {
      recordEditor.syncRecord({
        ...optimisticBase,
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.grade !== undefined ? { grade: data.grade } : {}),
        ...(data.episode !== undefined ? { episode: data.episode } : {}),
        ...(data.type !== undefined ? { type: data.type } : {}),
      })
    }

    try {
      const updated = await unwrap(api.records({ id }).patch(data))
      invalidateRecordCaches()
      recordEditor.syncRecord(updated)
      toast('Сохранено', { description: updated.title })
      return updated
    } catch (err) {
      if (optimisticBase) {
        recordEditor.syncRecord(optimisticBase)
      }
      toast.error('Ошибка обновления', {
        description: await parseApiError(err, 'Не удалось обновить запись'),
      })
      return null
    }
  }

  async function updatePoster(id: number, url: string): Promise<RecordEntity | null> {
    try {
      const updated = await unwrap(api.records({ id }).poster.patch({ url }))
      invalidateRecordCaches()
      recordEditor.syncRecord(updated)
      toast('Постер обновлён', { description: updated.title })
      return updated
    } catch (err) {
      toast.error('Ошибка обновления постера', {
        description: await parseApiError(err, 'Не удалось обновить постер'),
      })
      return null
    }
  }

  async function deleteRecord(id: number): Promise<boolean> {
    try {
      await assertOk(api.records({ id }).delete())
      invalidateRecordCaches()
      recordEditor.notifyDeleted(id)
      toast('Запись удалена')
      return true
    } catch (err) {
      toast.error('Ошибка удаления', {
        description: await parseApiError(err, 'Не удалось удалить запись'),
      })
      return false
    }
  }

  return {
    createFromLink,
    updateRecord,
    updatePoster,
    deleteRecord,
  }
}

import { computed, ref } from 'vue'
import { toast } from 'vue-sonner'
import { unwrap, type ArtifactItemDto } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { useConfirmDialog } from '@/stores/use-confirm-dialog'
import { parseApiError } from '@/utils/api-error'

const PAGE_SIZE = 50

export function useAdminArtifacts() {
  const api = useApi()
  const dialog = useConfirmDialog()

  const artifacts = ref<ArtifactItemDto[]>([])
  const isLoading = ref(true)
  const isRefreshing = ref(false)
  const isLoadingMore = ref(false)
  const error = ref<string | null>(null)
  const cursor = ref<string | null>(null)
  const listComplete = ref(true)
  const deletingIds = ref<Set<string>>(new Set())
  const hasMore = computed(() => !listComplete.value && Boolean(cursor.value))

  let requestSeq = 0

  async function fetchArtifacts(options: { silent?: boolean } = {}) {
    const seq = ++requestSeq
    isLoadingMore.value = false

    if (options.silent && artifacts.value.length > 0) {
      isRefreshing.value = true
    } else {
      isLoading.value = true
    }
    error.value = null

    try {
      const data = await unwrap(api.artifacts.get({ query: { limit: PAGE_SIZE } }))
      if (seq !== requestSeq) return
      artifacts.value = data.artifacts
      cursor.value = data.cursor
      listComplete.value = data.listComplete
    } catch (err) {
      if (seq !== requestSeq) return
      console.error('Failed to fetch artifacts:', err)
      const message = await parseApiError(err, 'Не удалось загрузить артефакты')
      if (options.silent && artifacts.value.length > 0) {
        toast.error(message)
      } else {
        error.value = message
      }
    } finally {
      if (seq === requestSeq) {
        isLoading.value = false
        isRefreshing.value = false
      }
    }
  }

  async function loadMore() {
    if (!cursor.value || listComplete.value || isLoadingMore.value || isRefreshing.value) return
    const seq = requestSeq
    const activeCursor = cursor.value
    isLoadingMore.value = true

    try {
      const data = await unwrap(
        api.artifacts.get({ query: { limit: PAGE_SIZE, cursor: activeCursor } }),
      )
      if (seq !== requestSeq) return
      const seen = new Set(artifacts.value.map((item) => item.id))
      const next = data.artifacts.filter((item) => !seen.has(item.id))
      artifacts.value = [...artifacts.value, ...next]
      cursor.value = data.cursor
      listComplete.value = data.listComplete
    } catch (err) {
      if (seq !== requestSeq) return
      console.error('Failed to load more artifacts:', err)
      toast.error(await parseApiError(err, 'Не удалось догрузить артефакты'))
    } finally {
      if (seq === requestSeq) {
        isLoadingMore.value = false
      }
    }
  }

  function isDeleting(id: string): boolean {
    return deletingIds.value.has(id)
  }

  function deleteArtifact(artifact: ArtifactItemDto, onDeleted?: (id: string) => void) {
    if (deletingIds.value.has(artifact.id)) return
    const label = artifact.title ? `«${artifact.title}» (${artifact.id})` : artifact.id

    dialog.openConfirm({
      title: 'Удалить артефакт?',
      description: `Артефакт ${label} будет удалён с Cloudflare и перестанет открываться по публичной ссылке.`,
      destructive: true,
      onConfirm: async () => {
        if (deletingIds.value.has(artifact.id)) return
        const nextDeleting = new Set(deletingIds.value)
        nextDeleting.add(artifact.id)
        deletingIds.value = nextDeleting

        try {
          await unwrap(api.artifacts({ id: artifact.id }).delete())
          artifacts.value = artifacts.value.filter((item) => item.id !== artifact.id)
          onDeleted?.(artifact.id)
          toast.success('Артефакт удалён')
        } catch (err) {
          console.error('Failed to delete artifact:', err)
          toast.error(await parseApiError(err, 'Не удалось удалить артефакт'))
          throw err
        } finally {
          const updated = new Set(deletingIds.value)
          updated.delete(artifact.id)
          deletingIds.value = updated
        }
      },
    })
  }

  return {
    artifacts,
    isLoading,
    isRefreshing,
    isLoadingMore,
    error,
    hasMore,
    isDeleting,
    fetchArtifacts,
    loadMore,
    deleteArtifact,
  }
}

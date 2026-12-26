import { useMutation, useQuery, useQueryCache } from '@pinia/colada'
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { STUDIO_ARTIFACTS_QUERY_KEY } from '@/composables/query-keys'
import { unwrap, type ArtifactItemDto } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { useConfirmDialog } from '@/stores/use-confirm-dialog'
import { parseApiError } from '@/utils/api-error'

const PAGE_SIZE = 50

interface ArtifactsQueryData {
  artifacts: ArtifactItemDto[]
  cursor: string | null
  listComplete: boolean
}

export function useStudioArtifacts() {
  const api = useApi()
  const dialog = useConfirmDialog()
  const queryCache = useQueryCache()

  const isLoadingMore = ref(false)
  const deletingIds = ref<Set<string>>(new Set())
  const errorMessage = ref<string | null>(null)
  let fetchGeneration = 0

  const {
    data,
    isLoading: isQueryLoading,
    error: queryError,
    refetch,
  } = useQuery<ArtifactsQueryData>({
    key: [STUDIO_ARTIFACTS_QUERY_KEY],
    placeholderData: (previous) => previous,
    query: async () => {
      fetchGeneration += 1
      isLoadingMore.value = false
      return await unwrap(api.artifacts.get({ query: { limit: PAGE_SIZE } }))
    },
  })

  watch(
    queryError,
    async (err) => {
      if (!err) {
        errorMessage.value = null
        return
      }
      console.error('Failed to fetch artifacts:', err)
      const message = await parseApiError(err, 'Не удалось загрузить артефакты')
      if (queryError.value === err) {
        errorMessage.value = message
      }
    },
    { immediate: true },
  )

  const { mutateAsync: removeArtifact } = useMutation({
    mutation: (id: string) => unwrap(api.artifacts({ id }).delete()),
    onSuccess: (_result, id) => {
      const current = queryCache.getQueryData<ArtifactsQueryData>([STUDIO_ARTIFACTS_QUERY_KEY])
      if (!current) return
      queryCache.setQueryData<ArtifactsQueryData>([STUDIO_ARTIFACTS_QUERY_KEY], {
        ...current,
        artifacts: current.artifacts.filter((item) => item.id !== id),
      })
    },
  })

  const artifacts = computed(() => data.value?.artifacts ?? [])
  const hasMore = computed(() =>
    Boolean(data.value && !data.value.listComplete && data.value.cursor),
  )
  const isLoading = computed(() => isQueryLoading.value && !data.value)
  const isRefreshing = computed(() => isQueryLoading.value && Boolean(data.value))
  const error = computed(() => (data.value ? null : errorMessage.value))

  async function fetchArtifacts(options: { silent?: boolean } = {}) {
    const hadData = Boolean(data.value)
    try {
      await refetch(true)
    } catch (err) {
      if (options.silent && hadData) {
        toast.error(await parseApiError(err, 'Не удалось загрузить артефакты'))
      }
    }
  }

  async function loadMore() {
    const current = data.value
    if (!current?.cursor || current.listComplete || isLoadingMore.value || isRefreshing.value) {
      return
    }
    const activeGeneration = fetchGeneration
    const activeCursor = current.cursor
    isLoadingMore.value = true

    try {
      const nextPage = await unwrap(
        api.artifacts.get({ query: { limit: PAGE_SIZE, cursor: activeCursor } }),
      )
      if (activeGeneration !== fetchGeneration) return

      const latest =
        queryCache.getQueryData<ArtifactsQueryData>([STUDIO_ARTIFACTS_QUERY_KEY]) ?? current
      const seen = new Set(latest.artifacts.map((item) => item.id))
      const appended = nextPage.artifacts.filter((item) => !seen.has(item.id))
      queryCache.setQueryData<ArtifactsQueryData>([STUDIO_ARTIFACTS_QUERY_KEY], {
        artifacts: [...latest.artifacts, ...appended],
        cursor: nextPage.cursor,
        listComplete: nextPage.listComplete,
      })
    } catch (err) {
      if (activeGeneration !== fetchGeneration) return
      console.error('Failed to load more artifacts:', err)
      toast.error(await parseApiError(err, 'Не удалось догрузить артефакты'))
    } finally {
      if (activeGeneration === fetchGeneration) {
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
          await removeArtifact(artifact.id)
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

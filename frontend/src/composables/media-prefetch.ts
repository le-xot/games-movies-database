import { nextTick, watch } from 'vue'
import { prefetchPrintsWorkspace } from '@/composables/prints-prefetch'
import { GENRES_BY_PATH, type GenreRecordsStore } from '@/lib/genre-registry'
import { ROUTER_PATHS } from '@/router/router-paths'
import { preloadImage } from '@/utils/image'

/**
 * Сколько первых постеров раздела прогреваем при наведении: три полных ряда
 * 5-колоночной десктопной сетки закрывают первый экран без лишней нагрузки.
 */
export const PREFETCH_POSTER_LIMIT = 15

const pendingPosterWatches = new Map<string, () => void>()

function warmPosters(
  items: Pick<GenreRecordsStore, 'items'>['items'],
  preload: (url?: string | null) => void,
) {
  for (const item of items.slice(0, PREFETCH_POSTER_LIMIT)) {
    if (item.posterUrl) {
      preload(item.posterUrl)
    }
  }
}

export function warmStorePosters(
  key: string,
  store: Pick<GenreRecordsStore, 'items' | 'isLoading'>,
  preload: (url?: string | null) => void = preloadImage,
) {
  if (store.items.length > 0) {
    pendingPosterWatches.get(key)?.()
    warmPosters(store.items, preload)
    return
  }

  if (pendingPosterWatches.has(key)) return

  let sawLoading = store.isLoading
  let settled = false

  const cleanup = () => {
    if (settled) return
    settled = true
    stop()
    pendingPosterWatches.delete(key)
  }

  const stop = watch(
    () => [store.items, store.isLoading] as const,
    ([items, isLoading]) => {
      if (items.length > 0) {
        warmPosters(items, preload)
        cleanup()
        return
      }
      if (isLoading) {
        sawLoading = true
      } else if (sawLoading) {
        cleanup()
      }
    },
  )

  pendingPosterWatches.set(key, cleanup)

  // defineQuery запускает первичный fetch в post-flush очереди: если после
  // nextTick загрузка так и не началась (кэшированный пустой раздел), снимаем вотчер.
  void nextTick(() => {
    if (settled) return
    if (store.items.length > 0) {
      warmPosters(store.items, preload)
      cleanup()
    } else if (!store.isLoading && !sawLoading) {
      cleanup()
    }
  })
}

/**
 * Прогрев данных и первых постеров раздела до клика: пока курсор висит на
 * пункте меню, уходят запрос записей и предзагрузка обложек в memory cache,
 * чтобы переключение происходило без скелетона и без фейда из серой заглушки.
 */
export function prefetchMediaRecords(path: string) {
  if (path === ROUTER_PATHS.prints) {
    void prefetchPrintsWorkspace()
    return
  }

  const entry = GENRES_BY_PATH.get(path)
  if (!entry) return

  void entry
    .prefetch()
    .then((store) => warmStorePosters(entry.path, store))
    .catch(() => {})
}

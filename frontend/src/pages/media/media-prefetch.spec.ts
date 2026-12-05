import { describe, expect, it } from 'bun:test'
import { PiniaColada, defineQuery } from '@pinia/colada'
import { createPinia, setActivePinia } from 'pinia'
import { createApp, reactive } from 'vue'
import { useRecordsList } from '@/composables/factories/records-list'
import { PREFETCH_POSTER_LIMIT, warmStorePosters } from '@/pages/media/media-prefetch'
import type { RecordEntity } from '@/lib/api'
import type { GenreRecordsStore } from '@/lib/genre-registry'

function makeRecord(id: number, posterUrl: string | null = `https://img.test/${id}.jpg`) {
  return { id, posterUrl } as RecordEntity
}

async function flushPromises() {
  await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('warmStorePosters', () => {
  it('immediately preloads at most PREFETCH_POSTER_LIMIT non-empty posters when items are cached', () => {
    const items = Array.from({ length: PREFETCH_POSTER_LIMIT + 5 }, (_, index) =>
      makeRecord(index + 1, index === 2 ? null : `https://img.test/${index + 1}.jpg`),
    )
    const store = reactive<Pick<GenreRecordsStore, 'items' | 'isLoading'>>({
      items,
      isLoading: false,
    })

    const preloaded: string[] = []
    warmStorePosters('/db/cached', store, (url) => {
      if (url) preloaded.push(url)
    })

    expect(preloaded).toHaveLength(PREFETCH_POSTER_LIMIT - 1)
    expect(preloaded[0]).toBe('https://img.test/1.jpg')
    expect(preloaded.at(-1)).toBe(`https://img.test/${PREFETCH_POSTER_LIMIT}.jpg`)
  })

  it('waits for defineQuery post-flush fetch and warms posters once records arrive', async () => {
    const pinia = createPinia()
    const app = createApp({ render: () => null })
    app.use(pinia)
    app.use(PiniaColada, {
      pinia,
      queryOptions: { staleTime: 30_000, refetchOnMount: true, refetchOnWindowFocus: false },
    })
    setActivePinia(pinia)

    let resolveFetch!: (items: RecordEntity[]) => void
    const useAnimeQuery = defineQuery(() => {
      const list = useRecordsList<RecordEntity>(() => ({
        key: ['anime-prefetch-test'],
        pageSize: 50,
        errorMessage: 'err',
        fetchPage: () =>
          new Promise((resolve) => {
            resolveFetch = (items) => resolve({ items, total: items.length })
          }),
      }))

      return reactive({
        items: list.items,
        isLoading: list.isLoading,
      })
    })

    const store = app.runWithContext(() => useAnimeQuery())!
    const preloaded: string[] = []
    const recordPreload = (url?: string | null) => {
      if (url) preloaded.push(url)
    }

    // Повторные наведения до ответа API не плодят лишние прогревы.
    warmStorePosters('/db/anime-test', store, recordPreload)
    warmStorePosters('/db/anime-test', store, recordPreload)
    await flushPromises()
    expect(preloaded).toEqual([])

    resolveFetch([makeRecord(1), makeRecord(2, null), makeRecord(3)])
    await flushPromises()

    expect(preloaded).toEqual(['https://img.test/1.jpg', 'https://img.test/3.jpg'])
  })

  it('stops watching cleanly when loading finishes empty', async () => {
    const store = reactive<Pick<GenreRecordsStore, 'items' | 'isLoading'>>({
      items: [],
      isLoading: true,
    })

    const preloaded: string[] = []
    warmStorePosters('/db/empty-test', store, (url) => {
      if (url) preloaded.push(url)
    })

    store.isLoading = false
    await flushPromises()

    // Поздняя мутация стора не должна срабатывать на уже снятом вотчере.
    store.items = [makeRecord(99)]
    await flushPromises()

    expect(preloaded).toEqual([])
  })
})

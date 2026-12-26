import { describe, expect, it } from 'bun:test'
import { PiniaColada, useQueryCache } from '@pinia/colada'
import { createPinia, setActivePinia } from 'pinia'
import { createApp, effectScope } from 'vue'
import {
  nextPageParam,
  useRecordsList,
  type RecordsListPage,
} from '@/composables/factories/records-list'

async function flushPromises() {
  await Promise.resolve()
  await new Promise((resolveTimer) => setTimeout(resolveTimer, 0))
}

describe('nextPageParam', () => {
  it('возвращает следующую страницу, пока загружено меньше total', () => {
    expect(nextPageParam(24, 50, 1)).toBe(2)
  })

  it('возвращает undefined, когда всё загружено', () => {
    expect(nextPageParam(50, 50, 1)).toBeUndefined()
  })

  it('считает по всем страницам, а не только по последней', () => {
    expect(nextPageParam(48, 50, 2)).toBe(3)
    expect(nextPageParam(50, 50, 3)).toBeUndefined()
  })

  it('возвращает undefined для пустого результата', () => {
    expect(nextPageParam(0, 0, 1)).toBeUndefined()
  })
})

describe('useRecordsList', () => {
  it('не переключает isLoading в true при фоновом refetch уже загруженной пустой страницы', async () => {
    const pinia = createPinia()
    const app = createApp({ render: () => null })
    app.use(pinia)
    app.use(PiniaColada, {
      pinia,
      queryOptions: { staleTime: 30_000, refetchOnMount: true, refetchOnWindowFocus: false },
    })
    setActivePinia(pinia)

    let fetchCount = 0
    let resolveInitial!: (page: RecordsListPage<{ id: number }>) => void
    let resolveRefetch!: (page: RecordsListPage<{ id: number }>) => void

    const scope = effectScope()
    const list = app.runWithContext(() =>
      scope.run(() =>
        useRecordsList<{ id: number }>(() => ({
          key: ['empty-list-test'],
          pageSize: 50,
          keepPreviousData: true,
          errorMessage: 'Ошибка загрузки',
          fetchPage: () => {
            fetchCount += 1
            if (fetchCount === 1) {
              return new Promise<RecordsListPage<{ id: number }>>((resolve) => {
                resolveInitial = resolve
              })
            }
            return new Promise<RecordsListPage<{ id: number }>>((resolve) => {
              resolveRefetch = resolve
            })
          },
        })),
      ),
    )!

    await flushPromises()
    expect(fetchCount).toBe(1)
    expect(list.isLoading.value).toBe(true)

    resolveInitial({ items: [], total: 0 })
    await flushPromises()

    expect(list.isLoading.value).toBe(false)
    expect(list.items.value).toEqual([])
    expect(list.total.value).toBe(0)

    const queryCache = app.runWithContext(() => useQueryCache())
    const invalidation = queryCache.invalidateQueries({ key: ['empty-list-test'] })
    await flushPromises()

    expect(fetchCount).toBe(2)
    expect(list.isLoading.value).toBe(false)

    resolveRefetch({ items: [], total: 0 })
    await invalidation
    await flushPromises()

    expect(list.isLoading.value).toBe(false)
    expect(list.items.value).toEqual([])

    scope.stop()
  })
})

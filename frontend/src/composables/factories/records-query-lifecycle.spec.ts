import { describe, expect, it } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { PiniaColada, defineQuery, useQueryCache } from '@pinia/colada'
import { createPinia, setActivePinia } from 'pinia'
import { createApp, effectScope, reactive } from 'vue'
import { useRecordsList } from '@/composables/factories/records-list'

const SRC_DIR = resolve(import.meta.dir, '../..')
/**
 * Единственное исключение: `use-user.ts` инициализируется в `main.ts` до `app.mount()`
 * на всё время жизни приложения и никогда не привязывается к размонтируемой странице.
 */
const ALLOWED_QUERY_STORES = new Set(['stores/use-user.ts'])

function walkTsFiles(dir: string): string[] {
  const result: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      result.push(...walkTsFiles(full))
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) {
      result.push(full)
    }
  }
  return result
}

async function flushPromises() {
  await Promise.resolve()
  await new Promise((resolveTimer) => setTimeout(resolveTimer, 0))
}

describe('records query lifecycle (defineQuery + WS invalidation)', () => {
  it('stays active after leaving and returning to the page and refetches on WS invalidation', async () => {
    const pinia = createPinia()
    const app = createApp({ render: () => null })
    app.use(pinia)
    app.use(PiniaColada, {
      pinia,
      queryOptions: { staleTime: 30_000, refetchOnMount: true, refetchOnWindowFocus: false },
    })
    setActivePinia(pinia)

    let serverStatus = 'QUEUE'
    let fetchCount = 0

    const useSharedRecords = defineQuery(() => {
      const list = useRecordsList(() => ({
        key: ['games', { genre: 'GAME' }],
        pageSize: 50,
        keepPreviousData: true,
        errorMessage: 'Не удалось загрузить записи',
        fetchPage: async () => {
          fetchCount += 1
          return {
            items: [{ id: 1, title: 'Hades', status: serverStatus }],
            total: 1,
          }
        },
      }))

      return reactive({
        items: list.items,
        total: list.total,
      })
    })

    const queryCache = app.runWithContext(() => useQueryCache())

    // 1. Первый заход на страницу жанра.
    const visit1 = effectScope()
    const store1 = app.runWithContext(() => visit1.run(() => useSharedRecords()))!
    await flushPromises()

    expect(fetchCount).toBe(1)
    expect(store1.items[0]?.status).toBe('QUEUE')
    expect(queryCache.getEntries({ key: ['games'] })[0]?.active).toBe(true)

    // 2. Уход со страницы (например, в Студию) — трекинг снимается.
    visit1.stop()
    expect(queryCache.getEntries({ key: ['games'] })[0]?.active).toBe(false)

    // 3. Пока пользователь на другой странице, пришёл WS `update-records`:
    // запись помечается stale без лишнего фонового запроса.
    serverStatus = 'DONE'
    await queryCache.invalidateQueries({ key: ['games'] })
    expect(fetchCount).toBe(1)

    // 4. Возврат на страницу жанра — данные сразу догружаются и снова активны.
    const visit2 = effectScope()
    const store2 = app.runWithContext(() => visit2.run(() => useSharedRecords()))!
    await flushPromises()

    expect(fetchCount).toBe(2)
    expect(store2.items[0]?.status).toBe('DONE')
    expect(queryCache.getEntries({ key: ['games'] })[0]?.active).toBe(true)

    // 5. На открытой странице приходит новый WS `update-records` — карточка обновляется мгновенно.
    serverStatus = 'PROGRESS'
    await queryCache.invalidateQueries({ key: ['games'] })
    await flushPromises()

    expect(fetchCount).toBe(3)
    expect(store2.items[0]?.status).toBe('PROGRESS')

    visit2.stop()
  })

  it('recovers after cache entry garbage collection while away', async () => {
    const pinia = createPinia()
    const app = createApp({ render: () => null })
    app.use(pinia)
    app.use(PiniaColada, {
      pinia,
      queryOptions: { staleTime: 30_000, refetchOnMount: true, refetchOnWindowFocus: false },
    })
    setActivePinia(pinia)

    let serverStatus = 'QUEUE'
    let fetchCount = 0

    const useSharedRecords = defineQuery(() => {
      const list = useRecordsList(() => ({
        key: ['movie', { genre: 'MOVIE' }],
        pageSize: 50,
        keepPreviousData: true,
        errorMessage: 'Не удалось загрузить записи',
        fetchPage: async () => {
          fetchCount += 1
          return {
            items: [{ id: 2, title: 'Dune', status: serverStatus }],
            total: 1,
          }
        },
      }))

      return reactive({ items: list.items })
    })

    const queryCache = app.runWithContext(() => useQueryCache())

    const visit1 = effectScope()
    app.runWithContext(() => visit1.run(() => useSharedRecords()))
    await flushPromises()
    expect(fetchCount).toBe(1)

    visit1.stop()

    // Имитируем удаление записи из кэша по истечении gcTime (5 минут в простое).
    const entry = queryCache.getEntries({ key: ['movie'] })[0]
    expect(entry).toBeDefined()
    queryCache.remove(entry!)
    expect(queryCache.getEntries({ key: ['movie'] })).toHaveLength(0)

    serverStatus = 'DONE'
    const visit2 = effectScope()
    const store2 = app.runWithContext(() => visit2.run(() => useSharedRecords()))!
    await flushPromises()

    expect(fetchCount).toBe(2)
    expect(store2.items[0]?.status).toBe('DONE')
    expect(queryCache.getEntries({ key: ['movie'] })[0]?.active).toBe(true)

    visit2.stop()
  })
})

describe('архитектурная ловушка: Pinia defineStore + @pinia/colada', () => {
  it('запрещает вызывать useQuery / useInfiniteQuery / useRecordsList внутри defineStore', () => {
    const violations: string[] = []

    for (const file of walkTsFiles(SRC_DIR)) {
      const rel = relative(SRC_DIR, file).replaceAll('\\', '/')
      if (ALLOWED_QUERY_STORES.has(rel)) continue

      const content = readFileSync(file, 'utf8')
      const hasDefineStore = /\bdefineStore\s*\(/.test(content)
      const hasColadaQuery = /\b(?:useQuery|useInfiniteQuery|useRecordsList)\s*[<(]/.test(content)
      if (hasDefineStore && hasColadaQuery) {
        violations.push(rel)
      }
    }

    expect(violations).toEqual([])
  })
})

import { describe, expect, it, mock } from 'bun:test'
import { PiniaColada } from '@pinia/colada'
import { createPinia, setActivePinia } from 'pinia'
import { computed, createApp, h, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { usePrintsRouteState } from '@/pages/prints/composables/use-prints-route-state'
import type { ScrollContainerRef } from '@/composables/use-scroll-container'
import type { PrintFolderDto, PrintItemDto } from '@/lib/api'

const NOW = '2026-12-28T00:00:00.000Z'

function makePrint(id: string, folderId: string | null = null): PrintItemDto {
  return {
    id,
    folderId,
    title: `Принт ${id}`,
    description: null,
    sourceUrl: null,
    covers: [],
    files: [],
    createdAt: NOW,
    updatedAt: NOW,
  }
}

function makeFolder(id: string): PrintFolderDto {
  return {
    id,
    parentId: null,
    name: `Папка ${id}`,
    slug: id,
    sortOrder: 0,
    printCount: 0,
    createdAt: NOW,
    updatedAt: NOW,
  }
}

async function flush() {
  await nextTick()
  await new Promise((resolve) => setTimeout(resolve, 15))
  await nextTick()
}

async function withPrintsEnv<T>(
  initialUrl: string,
  fetchImpl: (url: string) => Response | Promise<Response>,
  run: (ctx: {
    router: Router
    folders: ReturnType<typeof ref<PrintFolderDto[]>>
    isFoldersFetched: ReturnType<typeof ref<boolean>>
    prints: ReturnType<typeof ref<PrintItemDto[]>>
    scrollTo: ReturnType<typeof mock>
    state: ReturnType<typeof usePrintsRouteState>
  }) => Promise<T>,
): Promise<T> {
  const realFetch = globalThis.fetch
  const realDocument = (globalThis as { document?: unknown }).document
  const pinia = createPinia()
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: { render: () => h('div') } },
      { path: '/prints', name: 'prints', component: { render: () => h('div') } },
    ],
  })
  const app = createApp({ render: () => h('div') })
  app.use(pinia)
  app.use(PiniaColada)
  app.use(router)
  setActivePinia(pinia)

  ;(globalThis as { document?: { title: string } }).document = { title: '' }
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    return await fetchImpl(url)
  }) as unknown as typeof fetch

  await router.push('/')
  await router.push(initialUrl)
  await router.isReady()

  const folders = ref<PrintFolderDto[]>([])
  const isFoldersFetched = ref(false)
  const prints = ref<PrintItemDto[]>([])
  const scrollTo = mock(() => {})
  const scrollContainer = ref({ scrollTo } as unknown as HTMLElement) as ScrollContainerRef

  return await app
    .runWithContext(async () => {
      const state = usePrintsRouteState({
        folders: computed(() => folders.value),
        isFoldersFetched: computed(() => isFoldersFetched.value),
        prints: computed(() => prints.value),
        scrollContainer,
      })
      return await run({
        router,
        folders,
        isFoldersFetched,
        prints,
        scrollTo,
        state,
      })
    })
    .finally(() => {
      globalThis.fetch = realFetch
      if (realDocument === undefined) {
        delete (globalThis as { document?: unknown }).document
      } else {
        ;(globalThis as { document?: unknown }).document = realDocument
      }
    })
}

describe('usePrintsRouteState', () => {
  it('clears stale ?folder=<id> even when 0 folders exist after fetch completes', async () => {
    await withPrintsEnv(
      '/prints?folder=deleted-folder',
      () =>
        new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      async ({ router, isFoldersFetched }) => {
        expect(router.currentRoute.value.query.folder).toBe('deleted-folder')

        isFoldersFetched.value = true
        await flush()

        expect(router.currentRoute.value.query.folder).toBeUndefined()
      },
    )
  })

  it('defaults includeSubfolders to true inside folders, syncs ?q= search, and supports browser Back through modal and folders', async () => {
    await withPrintsEnv(
      '/prints',
      () =>
        new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      async ({ router, folders, isFoldersFetched, prints, state, scrollTo }) => {
        folders.value = [makeFolder('f1'), makeFolder('f2')]
        isFoldersFetched.value = true
        const p1 = makePrint('p1', 'f1')
        prints.value = [p1]
        await flush()

        expect(state.includeSubfolders.value).toBe(false)

        await state.navigateFolder('f1')
        await flush()
        expect(router.currentRoute.value.query).toEqual({ folder: 'f1' })
        expect(state.includeSubfolders.value).toBe(true)
        expect(scrollTo).toHaveBeenCalledTimes(1)

        await state.toggleIncludeSubfolders(false)
        await flush()
        expect(router.currentRoute.value.query).toEqual({ folder: 'f1', flat: '1' })
        expect(state.includeSubfolders.value).toBe(false)

        await state.toggleIncludeSubfolders(true)
        await flush()
        expect(router.currentRoute.value.query).toEqual({ folder: 'f1' })

        await state.setSearchQuery('моталка')
        await flush()
        expect(router.currentRoute.value.query).toEqual({ folder: 'f1', q: 'моталка' })
        expect(state.searchQuery.value).toBe('моталка')

        await state.openPrintDetail(p1)
        await flush()
        expect(router.currentRoute.value.query).toEqual({
          folder: 'f1',
          q: 'моталка',
          print: 'p1',
        })
        expect(state.isDetailOpen.value).toBe(true)

        // Закрытие модалки возвращает в ту же папку без вылета со страницы /prints.
        await state.closePrintDetail()
        await flush()
        expect(router.currentRoute.value.path).toBe('/prints')
        expect(router.currentRoute.value.query).toEqual({ folder: 'f1', q: 'моталка' })
        expect(state.isDetailOpen.value).toBe(false)

        // Ещё одно нажатие Back в браузере возвращает из папки f1 обратно во «Все принты».
        router.back()
        await flush()
        expect(router.currentRoute.value.path).toBe('/prints')
        expect(router.currentRoute.value.query).toEqual({})
      },
    )
  })

  it('fetches deep-linked ?print=<id> outside current list via GET /api/prints/:id and stays on /prints when closed directly', async () => {
    const p1 = makePrint('p1', 'f1')
    const p2 = makePrint('p2', 'f2')

    await withPrintsEnv(
      '/prints?folder=f1&print=p2',
      (url) => {
        if (url.endsWith('/api/prints/p2')) {
          return new Response(JSON.stringify(p2), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        if (url.endsWith('/api/prints/transient')) {
          return new Response(JSON.stringify({ statusCode: 503, message: 'Service Unavailable' }), {
            status: 503,
            headers: { 'content-type': 'application/json' },
          })
        }
        return new Response(JSON.stringify({ statusCode: 404, message: 'Not Found' }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        })
      },
      async ({ router, folders, isFoldersFetched, prints, state }) => {
        folders.value = [makeFolder('f1'), makeFolder('f2')]
        isFoldersFetched.value = true
        prints.value = [p1]
        await flush()

        expect(state.activePrint.value?.id).toBe('p2')

        // Закрытие deep-link модалки заменяет URL на папку f1, не уводя пользователя на `/`.
        await state.closePrintDetail()
        await flush()
        expect(router.currentRoute.value.path).toBe('/prints')
        expect(router.currentRoute.value.query).toEqual({ folder: 'f1' })

        // Временная ошибка 503 не должна стирать ?print= из адресной строки.
        await router.replace({ query: { folder: 'f1', print: 'transient' } })
        await flush()
        expect(router.currentRoute.value.query.print).toBe('transient')

        // Несуществующий ?print=missing очищается из URL при 404.
        await router.replace({ query: { folder: 'f1', print: 'missing' } })
        await flush()
        expect(router.currentRoute.value.query.print).toBeUndefined()
      },
    )
  })
})

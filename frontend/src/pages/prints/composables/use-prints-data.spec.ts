import { describe, expect, it } from 'bun:test'
import { PiniaColada, useQueryCache } from '@pinia/colada'
import { createPinia, setActivePinia } from 'pinia'
import { createApp, createRenderer, defineComponent, h, nextTick, ref } from 'vue'
import { prefetchPrintsFolder } from '@/composables/prints-prefetch'
import { PRINTS_LIST_QUERY_KEY } from '@/composables/query-keys'
import { getChildFolders, getPrintsSectionState } from '@/pages/prints/composables/print-tree'
import { usePrintsFolders, usePrintsList } from '@/pages/prints/composables/use-prints-data'
import type { PrintFolderDto, PrintItemDto } from '@/lib/api'

const NOW = '2026-12-28T00:00:00.000Z'

const FOLDERS: PrintFolderDto[] = [
  {
    id: 'p1',
    parentId: null,
    name: '3D-принтер',
    slug: '3d-printer',
    sortOrder: 0,
    printCount: 0,
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: 'c1',
    parentId: 'p1',
    name: 'Калибровка',
    slug: 'calibration',
    sortOrder: 0,
    printCount: 1,
    createdAt: NOW,
    updatedAt: NOW,
  },
]

const PRINT_C1: PrintItemDto = {
  id: 'pr1',
  folderId: 'c1',
  title: 'Калибровочный куб',
  description: null,
  sourceUrl: null,
  covers: [],
  files: [],
  createdAt: NOW,
  updatedAt: NOW,
}

async function flush(ms = 20) {
  await nextTick()
  await new Promise((resolve) => setTimeout(resolve, ms))
  await nextTick()
}

function makeNoopRenderer() {
  const noop = () => {}
  return createRenderer<object, object>({
    patchProp: noop,
    insert: noop,
    remove: noop,
    createElement: () => ({}),
    createText: () => ({}),
    createComment: () => ({}),
    setText: noop,
    setElementText: noop,
    parentNode: () => null,
    nextSibling: () => null,
  })
}

describe('usePrintsFolders / usePrintsList transitions', () => {
  it('treats both queries as initial loading on the first component render pass before onMounted', () => {
    const realFetch = globalThis.fetch
    globalThis.fetch = (async () =>
      new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch

    const snapshots: Array<{
      foldersLoading: boolean
      printsLoading: boolean
      summary: string
      showPrintsSection: boolean
    }> = []

    const pinia = createPinia()
    setActivePinia(pinia)

    const Probe = defineComponent({
      setup() {
        const folders = usePrintsFolders()
        const list = usePrintsList(() => ({
          folderId: 'p1',
          includeSubfolders: false,
          search: '',
        }))
        return () => {
          const state = getPrintsSectionState({
            childFolderCount: 0,
            printCount: list.prints.value.length,
            isPrintsLoading: list.isInitialLoading.value,
            isFoldersLoading: folders.isInitialLoading.value,
            hasPrintsError: Boolean(list.error.value),
            hasFoldersError: Boolean(folders.error.value),
            hasSearch: false,
            selectedFolderId: 'p1',
            includeSubfolders: false,
          })
          snapshots.push({
            foldersLoading: folders.isInitialLoading.value,
            printsLoading: list.isInitialLoading.value,
            summary: state.summary,
            showPrintsSection: state.showPrintsSection,
          })
          return h('div')
        }
      },
    })

    const renderer = makeNoopRenderer()
    const app = renderer.createApp(Probe)
    app.use(pinia)
    app.use(PiniaColada)

    try {
      app.mount({})
      expect(snapshots[0]).toEqual({
        foldersLoading: true,
        printsLoading: true,
        summary: '',
        showPrintsSection: false,
      })
    } finally {
      app.unmount()
      globalThis.fetch = realFetch
    }
  })

  it('prevents false empty state and cross-folder card leaks while navigating, searching, and toggling recursion', async () => {
    const realFetch = globalThis.fetch
    let holdPrints = false
    let releasePrints: (() => void) | null = null

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.includes('/api/prints/folders')) {
        return new Response(JSON.stringify(FOLDERS), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      if (holdPrints) {
        await new Promise<void>((resolve) => {
          releasePrints = resolve
        })
      }
      const parsed = new URL(url, 'http://localhost')
      const fid = parsed.searchParams.get('folderId')
      const inc = parsed.searchParams.get('includeSubfolders') === 'true'
      const search = parsed.searchParams.get('search') ?? ''
      let items: PrintItemDto[] = []
      if (fid === 'c1' || (fid === 'p1' && inc) || !fid) {
        items = [PRINT_C1]
      }
      if (search && !PRINT_C1.title.toLowerCase().includes(search.toLowerCase())) {
        items = []
      }
      return new Response(JSON.stringify(items), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as unknown as typeof fetch

    const pinia = createPinia()
    const app = createApp({ render: () => h('div') })
    app.use(pinia)
    app.use(PiniaColada)
    setActivePinia(pinia)

    try {
      await app.runWithContext(async () => {
        const folderId = ref<string | undefined>('p1')
        const includeSubfolders = ref(false)
        const search = ref('')
        const folders = usePrintsFolders()
        const list = usePrintsList(() => ({
          folderId: folderId.value,
          includeSubfolders: includeSubfolders.value,
          search: search.value,
        }))

        const computeState = () => {
          const hasSearch = search.value.trim() !== ''
          const realId = folderId.value && folderId.value !== 'root' ? folderId.value : null
          const childFolders = hasSearch ? [] : getChildFolders(folders.folders.value, realId)
          return getPrintsSectionState({
            childFolderCount: childFolders.length,
            printCount: list.prints.value.length,
            isPrintsLoading: list.isInitialLoading.value,
            isFoldersLoading: folders.isInitialLoading.value,
            hasPrintsError: Boolean(list.error.value),
            hasFoldersError: Boolean(folders.error.value),
            hasSearch,
            selectedFolderId: folderId.value,
            includeSubfolders: includeSubfolders.value,
          })
        }

        // 1. Empty parent folder with subfolder settles with hidden prints section.
        await flush()
        expect(list.prints.value).toEqual([])
        expect(computeState()).toMatchObject({
          showPrintsSection: false,
          summary: '1 папка',
        })

        // 2. Navigating from empty parent p1 to uncached non-empty leaf c1 stays in loading state (no false 0 prints / empty state / skeletons).
        holdPrints = true
        folderId.value = 'c1'
        await flush()
        expect(list.isInitialLoading.value).toBe(true)
        expect(computeState()).toMatchObject({
          showPrintsSection: false,
          summary: '',
        })
        releasePrints?.()
        holdPrints = false
        await flush()
        expect(list.prints.value).toHaveLength(1)
        expect(computeState()).toMatchObject({
          showPrintsSection: true,
          summary: '1 принт',
        })

        // 3. Searching within non-empty c1 keeps previous cards as placeholder while request is in flight.
        holdPrints = true
        search.value = 'куб'
        await flush()
        expect(list.isInitialLoading.value).toBe(false)
        expect(list.prints.value).toHaveLength(1)
        releasePrints?.()
        holdPrints = false
        await flush()
        search.value = ''
        await flush()

        // 4. Navigating from non-empty c1 to uncached root does not leak c1's card into root.
        holdPrints = true
        folderId.value = 'root'
        await flush()
        expect(list.prints.value).toEqual([])
        expect(list.isInitialLoading.value).toBe(true)
        expect(computeState()).toMatchObject({
          showPrintsSection: false,
          summary: '1 папка',
        })
        releasePrints?.()
        holdPrints = false
        await flush()
        expect(computeState()).toMatchObject({
          showPrintsSection: false,
          summary: '1 папка',
        })

        // 5. Typing a search query from empty root stays in loading state instead of flashing "nothing found".
        holdPrints = true
        search.value = 'куб'
        await flush()
        expect(list.isInitialLoading.value).toBe(true)
        expect(computeState()).toMatchObject({
          showPrintsSection: false,
          summary: '',
        })
        releasePrints?.()
        holdPrints = false
        await flush()
        expect(list.isInitialLoading.value).toBe(false)
        expect(computeState()).toMatchObject({
          showPrintsSection: true,
          summary: '0 принтов',
          emptyTitle: 'По вашему запросу ничего не нашлось',
        })

        // 6. Toggling recursion off (deep -> flat) on the same folder does not leak deep cards while loading.
        folderId.value = 'p1'
        includeSubfolders.value = true
        search.value = 'куб'
        await flush()
        expect(list.prints.value).toHaveLength(1)

        holdPrints = true
        includeSubfolders.value = false
        await flush()
        expect(list.prints.value).toEqual([])
        expect(list.isInitialLoading.value).toBe(true)
        releasePrints?.()
        holdPrints = false
        await flush()
        expect(list.prints.value).toEqual([])
        expect(list.isInitialLoading.value).toBe(false)
      })
    } finally {
      globalThis.fetch = realFetch
    }
  })

  it('restores isInitialLoading while retrying after an initial load error', async () => {
    const realFetch = globalThis.fetch
    let shouldFail = true
    let holdRequests = false
    const releases: Array<() => void> = []

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (holdRequests) {
        await new Promise<void>((resolve) => {
          releases.push(resolve)
        })
      }
      if (shouldFail) {
        return new Response(JSON.stringify({ message: 'boom' }), {
          status: 500,
          headers: { 'content-type': 'application/json' },
        })
      }
      if (url.includes('/api/prints/folders')) {
        return new Response(JSON.stringify(FOLDERS), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response(JSON.stringify([PRINT_C1]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as unknown as typeof fetch

    const pinia = createPinia()
    const app = createApp({ render: () => h('div') })
    app.use(pinia)
    app.use(PiniaColada)
    setActivePinia(pinia)

    try {
      await app.runWithContext(async () => {
        const folders = usePrintsFolders()
        const list = usePrintsList(() => ({
          folderId: 'c1',
          includeSubfolders: false,
          search: '',
        }))

        await flush()
        expect(Boolean(folders.error.value)).toBe(true)
        expect(Boolean(list.error.value)).toBe(true)
        expect(folders.isInitialLoading.value).toBe(false)
        expect(list.isInitialLoading.value).toBe(false)

        shouldFail = false
        holdRequests = true
        const retryFolders = folders.refetch()
        const retryPrints = list.refetch()
        await flush()

        expect(folders.isInitialLoading.value).toBe(true)
        expect(list.isInitialLoading.value).toBe(true)

        while (releases.length > 0) {
          releases.shift()?.()
        }
        await Promise.all([retryFolders, retryPrints])
        await flush()

        expect(folders.isInitialLoading.value).toBe(false)
        expect(list.isInitialLoading.value).toBe(false)
        expect(folders.folders.value).toHaveLength(2)
        expect(list.prints.value).toHaveLength(1)
      })
    } finally {
      globalThis.fetch = realFetch
    }
  })

  it('derives folder prints immediately from fresh all-prints cache and respects hover prefetch without loading flash', async () => {
    const realFetch = globalThis.fetch
    let holdFolderRequests = false
    const releases: Array<() => void> = []
    const requestedUrls: string[] = []

    const PRINT_ROOT: PrintItemDto = {
      ...PRINT_C1,
      id: 'pr-root',
      folderId: null,
      title: 'Корневой принт',
    }

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      requestedUrls.push(url)
      if (url.includes('/api/prints/folders')) {
        return new Response(JSON.stringify(FOLDERS), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      const parsed = new URL(url, 'http://localhost')
      const fid = parsed.searchParams.get('folderId')
      const inc = parsed.searchParams.get('includeSubfolders') === 'true'
      if (holdFolderRequests && fid) {
        await new Promise<void>((resolve) => {
          releases.push(resolve)
        })
      }
      let items: PrintItemDto[] = [PRINT_ROOT, PRINT_C1]
      if (fid === 'root') {
        items = inc ? [PRINT_ROOT, PRINT_C1] : [PRINT_ROOT]
      } else if (fid === 'p1') {
        items = inc ? [PRINT_C1] : []
      } else if (fid === 'c1') {
        items = [PRINT_C1]
      }
      return new Response(JSON.stringify(items), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as unknown as typeof fetch

    const pinia = createPinia()
    const app = createApp({ render: () => h('div') })
    app.use(pinia)
    app.use(PiniaColada)
    setActivePinia(pinia)

    try {
      await app.runWithContext(async () => {
        const folderId = ref<string | undefined>(undefined)
        const includeSubfolders = ref(false)
        const search = ref('')
        const folders = usePrintsFolders()
        const list = usePrintsList(() => ({
          folderId: folderId.value,
          includeSubfolders: includeSubfolders.value,
          search: search.value,
        }))

        await flush()
        expect(folders.folders.value).toHaveLength(2)
        expect(list.prints.value).toHaveLength(2)

        holdFolderRequests = true

        folderId.value = 'p1'
        await nextTick()
        expect(list.isInitialLoading.value).toBe(false)
        expect(list.prints.value).toEqual([])

        folderId.value = 'c1'
        await nextTick()
        expect(list.isInitialLoading.value).toBe(false)
        expect(list.prints.value.map((item) => item.id)).toEqual(['pr1'])

        folderId.value = 'root'
        await nextTick()
        expect(list.isInitialLoading.value).toBe(false)
        expect(list.prints.value.map((item) => item.id)).toEqual(['pr-root'])

        folderId.value = 'p1'
        includeSubfolders.value = true
        await nextTick()
        expect(list.isInitialLoading.value).toBe(false)
        expect(list.prints.value.map((item) => item.id)).toEqual(['pr1'])

        holdFolderRequests = false
        while (releases.length > 0) {
          releases.shift()?.()
        }
        await flush()

        const queryCache = useQueryCache()
        await queryCache.invalidateQueries({ key: [PRINTS_LIST_QUERY_KEY] })
        await flush()

        const requestsBeforePrefetch = requestedUrls.length
        await prefetchPrintsFolder({ folderId: 'c1', includeSubfolders: false, search: '' })
        expect(requestedUrls.length).toBe(requestsBeforePrefetch + 1)

        const requestsBeforeNavigate = requestedUrls.length
        includeSubfolders.value = false
        folderId.value = 'c1'
        await flush()
        expect(list.isInitialLoading.value).toBe(false)
        expect(list.prints.value.map((item) => item.id)).toEqual(['pr1'])
        expect(requestedUrls.length).toBe(requestsBeforeNavigate)
      })
    } finally {
      globalThis.fetch = realFetch
    }
  })
})

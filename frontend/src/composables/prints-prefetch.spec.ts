import { describe, expect, it } from 'bun:test'
import { PiniaColada, useQueryCache } from '@pinia/colada'
import { createPinia, setActivePinia } from 'pinia'
import { createApp, h, nextTick } from 'vue'
import { prefetchMediaRecords } from '@/composables/media-prefetch'
import {
  PREFETCH_PRINT_COVER_LIMIT,
  prefetchPrintsFolder,
  prefetchPrintsWorkspace,
  printsListQueryKey,
  warmPrintCovers,
} from '@/composables/prints-prefetch'
import { PRINTS_FOLDERS_QUERY_KEY } from '@/composables/query-keys'
import { ROUTER_PATHS } from '@/router/router-paths'
import type { PrintFolderDto, PrintItemDto } from '@/lib/api'

const NOW = '2026-12-28T00:00:00.000Z'

function makePrint(id: string, folderId: string | null, coverUrl: string | null): PrintItemDto {
  return {
    id,
    folderId,
    title: `Принт ${id}`,
    description: null,
    sourceUrl: null,
    covers: coverUrl
      ? [
          {
            id: `cov-${id}`,
            printId: id,
            url: coverUrl,
            sortOrder: 0,
            createdAt: NOW,
          },
          {
            id: `cov-${id}-2`,
            printId: id,
            url: `${coverUrl}-secondary`,
            sortOrder: 1,
            createdAt: NOW,
          },
        ]
      : [],
    files: [],
    createdAt: NOW,
    updatedAt: NOW,
  }
}

const FOLDER: PrintFolderDto = {
  id: 'f1',
  parentId: null,
  name: 'Органайзеры',
  slug: 'organizers',
  sortOrder: 0,
  printCount: 2,
  createdAt: NOW,
  updatedAt: NOW,
}

async function flush(ms = 20) {
  await nextTick()
  await new Promise((resolve) => setTimeout(resolve, ms))
  await nextTick()
}

describe('prints-prefetch', () => {
  it('warms at most PREFETCH_PRINT_COVER_LIMIT primary covers and skips items without covers', () => {
    const items = Array.from({ length: PREFETCH_PRINT_COVER_LIMIT + 4 }, (_, index) =>
      makePrint(`p-${index + 1}`, 'f1', index === 1 ? null : `/api/prints/covers/c-${index + 1}`),
    )

    const warmed: string[] = []
    warmPrintCovers(items, (url) => {
      if (url) warmed.push(url)
    })

    expect(warmed).toHaveLength(PREFETCH_PRINT_COVER_LIMIT - 1)
    expect(warmed[0]).toBe('/api/prints/covers/c-1')
    expect(warmed.at(-1)).toBe(`/api/prints/covers/c-${PREFETCH_PRINT_COVER_LIMIT}`)
  })

  it('prefetches folder prints into query cache, warms covers, and deduplicates concurrent/fresh hovers', async () => {
    const realFetch = globalThis.fetch
    let requestCount = 0
    let releaseFetch: (() => void) | null = null

    globalThis.fetch = (async () => {
      requestCount += 1
      await new Promise<void>((resolve) => {
        releaseFetch = resolve
      })
      return new Response(
        JSON.stringify([
          makePrint('p1', 'f1', '/api/prints/covers/c1'),
          makePrint('p2', 'f1', null),
        ]),
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
        },
      )
    }) as unknown as typeof fetch

    const pinia = createPinia()
    const app = createApp({ render: () => h('div') })
    app.use(pinia)
    app.use(PiniaColada)
    setActivePinia(pinia)

    try {
      await app.runWithContext(async () => {
        const warmed: string[] = []
        const recordPreload = (url?: string | null) => {
          if (url) warmed.push(url)
        }

        const first = prefetchPrintsFolder(
          { folderId: 'f1', includeSubfolders: false, search: '' },
          recordPreload,
        )
        const second = prefetchPrintsFolder(
          { folderId: 'f1', includeSubfolders: false, search: '' },
          recordPreload,
        )

        await flush()
        expect(requestCount).toBe(1)
        releaseFetch?.()
        await Promise.all([first, second])

        const queryCache = useQueryCache()
        const cached = queryCache.getQueryData<PrintItemDto[]>(
          printsListQueryKey({ folderId: 'f1', includeSubfolders: false, search: '' }),
        )
        expect(cached).toHaveLength(2)
        expect(warmed).toEqual(['/api/prints/covers/c1', '/api/prints/covers/c1'])

        await prefetchPrintsFolder(
          { folderId: 'f1', includeSubfolders: false, search: '' },
          recordPreload,
        )
        expect(requestCount).toBe(1)
      })
    } finally {
      globalThis.fetch = realFetch
    }
  })

  it('swallows network failures during prefetch and retries on subsequent hover', async () => {
    const realFetch = globalThis.fetch
    let shouldFail = true
    let requestCount = 0

    globalThis.fetch = (async () => {
      requestCount += 1
      if (shouldFail) {
        return new Response(JSON.stringify({ message: 'unavailable' }), {
          status: 503,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response(JSON.stringify([makePrint('p1', 'f1', '/api/prints/covers/c-ok')]), {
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
        const warmed: string[] = []
        await prefetchPrintsFolder(
          { folderId: 'f1', includeSubfolders: false, search: '' },
          (url) => {
            if (url) warmed.push(url)
          },
        )
        expect(requestCount).toBe(1)
        expect(warmed).toEqual([])

        shouldFail = false
        await prefetchPrintsFolder(
          { folderId: 'f1', includeSubfolders: false, search: '' },
          (url) => {
            if (url) warmed.push(url)
          },
        )
        expect(requestCount).toBe(2)
        expect(warmed).toEqual(['/api/prints/covers/c-ok'])
      })
    } finally {
      globalThis.fetch = realFetch
    }
  })

  it('prefetches both folders and default prints list on workspace hover and via prefetchMediaRecords(/prints)', async () => {
    const realFetch = globalThis.fetch
    const requestedUrls: string[] = []

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      requestedUrls.push(url)
      if (url.includes('/api/prints/folders')) {
        return new Response(JSON.stringify([FOLDER]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response(JSON.stringify([makePrint('p1', 'f1', '/api/prints/covers/c-ws')]), {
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
        const warmed: string[] = []
        await prefetchPrintsWorkspace((url) => {
          if (url) warmed.push(url)
        })

        const queryCache = useQueryCache()
        expect(queryCache.getQueryData<PrintFolderDto[]>([PRINTS_FOLDERS_QUERY_KEY])).toHaveLength(
          1,
        )
        expect(
          queryCache.getQueryData<PrintItemDto[]>(
            printsListQueryKey({ folderId: undefined, includeSubfolders: false, search: '' }),
          ),
        ).toHaveLength(1)
        expect(warmed).toEqual(['/api/prints/covers/c-ws'])
        expect(requestedUrls.some((url) => url.includes('/api/prints/folders'))).toBe(true)
        expect(requestedUrls.some((url) => /\/api\/prints(\?|$)/.test(url))).toBe(true)

        const countBefore = requestedUrls.length
        prefetchMediaRecords(ROUTER_PATHS.prints)
        await flush()
        expect(requestedUrls.length).toBe(countBefore)
      })
    } finally {
      globalThis.fetch = realFetch
    }
  })
})

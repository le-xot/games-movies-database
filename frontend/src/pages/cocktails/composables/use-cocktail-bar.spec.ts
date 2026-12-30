import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { PiniaColada, useQueryCache } from '@pinia/colada'
import { createPinia, setActivePinia } from 'pinia'
import { createApp, effectScope, h, nextTick } from 'vue'
import { COCKTAIL_BAR_KEY } from '@/composables/query-keys'
import {
  BAR_SAVE_DEBOUNCE_MS,
  GUEST_BAR_STORAGE_KEY,
  parseGuestBar,
  serializeGuestBar,
  useCocktailBar,
  withToggled,
  type CocktailBarApi,
} from '@/pages/cocktails/composables/use-cocktail-bar'
import { useUser } from '@/stores/use-user'
import type { CocktailBar } from '@/pages/cocktails/types'

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
}

type BarApiResponse = { data?: CocktailBar | null; error?: unknown; status: number }

const realFetch = globalThis.fetch
const originalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

const USER_A = {
  id: 'u1',
  login: 'alice',
  role: 'USER',
  profileImageUrl: '',
  color: '#000',
  hasCustomAvatar: false,
  avatarFrameId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
}

const USER_B = {
  ...USER_A,
  id: 'u2',
  login: 'bob',
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function okBar(ingredientIds: string[]): BarApiResponse {
  return { data: { ingredientIds }, error: null, status: 200 }
}

function failBar(status = 500): BarApiResponse {
  return { data: null, error: { status, value: { message: 'Server error' } }, status }
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function createMemoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear() {
      map.clear()
    },
    getItem(key: string) {
      return map.get(key) ?? null
    },
    key(index: number) {
      return [...map.keys()][index] ?? null
    },
    removeItem(key: string) {
      map.delete(key)
    },
    setItem(key: string, value: string) {
      map.set(key, value)
    },
  }
}

function flushMicrotasks(ms = 20) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error('Timed out waiting for condition')
    }
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

async function createBarHarness(options: {
  initialUser?: typeof USER_A | null
  barApi: CocktailBarApi
}) {
  let activeUser = options.initialUser === undefined ? USER_A : options.initialUser

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/auth/me')) {
      return activeUser ? jsonResponse(activeUser) : jsonResponse({ message: 'Unauthorized' }, 401)
    }
    return jsonResponse({ message: 'Not Found' }, 404)
  }) as unknown as typeof fetch

  const pinia = createPinia()
  const app = createApp({ render: () => h('div') })
  app.use(pinia)
  app.use(PiniaColada)
  setActivePinia(pinia)

  const userStore = app.runWithContext(() => useUser(pinia))
  await userStore.fetchUser()

  const queryCache = app.runWithContext(() => useQueryCache())
  const scope = effectScope()
  const bar = scope.run(() => app.runWithContext(() => useCocktailBar(options.barApi)))!

  return {
    bar,
    scope,
    queryCache,
    async setUser(next: typeof USER_A | null) {
      activeUser = next
      await userStore.refetchUser()
      await nextTick()
    },
  }
}

describe('parseGuestBar', () => {
  it('drops duplicates and empty entries', () => {
    expect(parseGuestBar('a,b,a')).toEqual(['a', 'b'])
  })

  it('treats missing storage as an empty bar', () => {
    expect(parseGuestBar(null)).toEqual([])
    expect(parseGuestBar('')).toEqual([])
  })

  it('ignores surrounding spaces', () => {
    expect(parseGuestBar(' gin , lime ')).toEqual(['gin', 'lime'])
  })
})

describe('serializeGuestBar', () => {
  it('joins ids with a comma', () => {
    expect(serializeGuestBar(['b', 'a'])).toBe('b,a')
  })

  it('round-trips through parsing', () => {
    expect(parseGuestBar(serializeGuestBar(['gin', 'lime']))).toEqual(['gin', 'lime'])
  })
})

describe('withToggled', () => {
  it('appends a missing id', () => {
    expect(withToggled(['a'], 'b')).toEqual(['a', 'b'])
  })

  it('removes an existing id', () => {
    expect(withToggled(['a', 'b'], 'a')).toEqual(['b'])
  })

  it('does not mutate the input', () => {
    const input = ['a']
    withToggled(input, 'b')
    expect(input).toEqual(['a'])
  })
})

describe('useCocktailBar', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    })
  })

  afterEach(() => {
    globalThis.fetch = realFetch
    if (originalStorageDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', originalStorageDescriptor)
    }
  })

  it('preserves newer toggles during an in-flight PUT and serializes the follow-up PUT', async () => {
    const putCalls: string[][] = []
    const put1 = createDeferred<BarApiResponse>()
    const put2 = createDeferred<BarApiResponse>()
    const putQueue = [put1, put2]

    const harness = await createBarHarness({
      barApi: {
        get: async () => okBar(['a']),
        put: ({ ingredientIds }) => {
          putCalls.push([...ingredientIds])
          return putQueue[putCalls.length - 1].promise
        },
      },
    })

    await waitFor(() => harness.bar.ingredientIds.value.length === 1)

    harness.bar.toggle('b')
    await waitFor(() => putCalls.length === 1)
    expect(putCalls[0]).toEqual(['a', 'b'])

    // Toggle 'c' while PUT #1 is still in flight.
    harness.bar.toggle('c')
    expect(harness.bar.ingredientIds.value).toEqual(['a', 'b', 'c'])

    // PUT #1 resolves with stale ['a', 'b']: must NOT revert mineIds or queryCache.
    put1.resolve(okBar(['a', 'b']))
    await nextTick()
    await flushMicrotasks()

    expect(harness.bar.ingredientIds.value).toEqual(['a', 'b', 'c'])
    expect(harness.queryCache.getQueryData<CocktailBar>([COCKTAIL_BAR_KEY])).toEqual({
      ingredientIds: ['a', 'b', 'c'],
    })

    // Serialized PUT #2 sends the latest snapshot.
    await waitFor(() => putCalls.length === 2)
    expect(putCalls[1]).toEqual(['a', 'b', 'c'])

    put2.resolve(okBar(['a', 'b', 'c']))
    await waitFor(() => !harness.bar.isSaving.value)

    expect(harness.bar.ingredientIds.value).toEqual(['a', 'b', 'c'])
    expect(harness.bar.saveError.value).toBeNull()

    harness.scope.stop()
  })

  it('does not double-send on scope dispose when clean PUT #1 is in flight', async () => {
    const putCalls: string[][] = []
    const put1 = createDeferred<BarApiResponse>()

    const harness = await createBarHarness({
      barApi: {
        get: async () => okBar(['a']),
        put: ({ ingredientIds }) => {
          putCalls.push([...ingredientIds])
          return put1.promise
        },
      },
    })

    await waitFor(() => harness.bar.ingredientIds.value.length === 1)

    harness.bar.toggle('b')
    await waitFor(() => putCalls.length === 1)

    harness.scope.stop()
    expect(putCalls).toHaveLength(1)

    put1.resolve(okBar(['a', 'b']))
    await flushMicrotasks(40)

    expect(putCalls).toHaveLength(1)
  })

  it('chains PUT #2 immediately after PUT #1 finishes when disposed with dirty edits', async () => {
    const putCalls: string[][] = []
    const put1 = createDeferred<BarApiResponse>()
    const put2 = createDeferred<BarApiResponse>()
    const putQueue = [put1, put2]

    const harness = await createBarHarness({
      barApi: {
        get: async () => okBar(['a']),
        put: ({ ingredientIds }) => {
          putCalls.push([...ingredientIds])
          return putQueue[putCalls.length - 1].promise
        },
      },
    })

    await waitFor(() => harness.bar.ingredientIds.value.length === 1)

    harness.bar.toggle('b')
    await waitFor(() => putCalls.length === 1)

    harness.bar.toggle('c')
    harness.scope.stop()
    expect(putCalls).toHaveLength(1)

    put1.resolve(okBar(['a', 'b']))
    // Chains immediately without waiting for BAR_SAVE_DEBOUNCE_MS.
    await waitFor(() => putCalls.length === 2, 200)
    expect(putCalls[1]).toEqual(['a', 'b', 'c'])

    put2.resolve(okBar(['a', 'b', 'c']))
    await flushMicrotasks()
  })

  it('prevents overlapping concurrent PUT #2 when PUT #1 outlasts debounce', async () => {
    const putCalls: string[][] = []
    const put1 = createDeferred<BarApiResponse>()
    const put2 = createDeferred<BarApiResponse>()
    const putQueue = [put1, put2]

    const harness = await createBarHarness({
      barApi: {
        get: async () => okBar(['a']),
        put: ({ ingredientIds }) => {
          putCalls.push([...ingredientIds])
          return putQueue[putCalls.length - 1].promise
        },
      },
    })

    await waitFor(() => harness.bar.ingredientIds.value.length === 1)

    harness.bar.toggle('b')
    await waitFor(() => putCalls.length === 1)

    harness.bar.toggle('c')
    // Wait longer than BAR_SAVE_DEBOUNCE_MS while PUT #1 is still in flight.
    await flushMicrotasks(BAR_SAVE_DEBOUNCE_MS + 80)
    expect(putCalls).toHaveLength(1)

    put1.resolve(okBar(['a', 'b']))
    await nextTick()
    expect(harness.bar.ingredientIds.value).toEqual(['a', 'b', 'c'])

    await waitFor(() => putCalls.length === 2)
    expect(putCalls[1]).toEqual(['a', 'b', 'c'])

    put2.resolve(okBar(['a', 'b', 'c']))
    await waitFor(() => !harness.bar.isSaving.value)

    harness.scope.stop()
  })

  it('recovers via retrySave after repeated failures and is a no-op once clean', async () => {
    const putCalls: string[][] = []

    const harness = await createBarHarness({
      barApi: {
        get: async () => okBar(['a']),
        put: async ({ ingredientIds }) => {
          putCalls.push([...ingredientIds])
          if (putCalls.length <= 2) return failBar(500)
          return okBar(ingredientIds)
        },
      },
    })

    await waitFor(() => harness.bar.ingredientIds.value.length === 1)

    harness.bar.toggle('b')
    await waitFor(() => putCalls.length === 1 && harness.bar.saveError.value !== null)
    expect(harness.bar.saveError.value).toBe('Не удалось сохранить бар')
    expect(harness.bar.ingredientIds.value).toEqual(['a', 'b'])

    // Repeat failure keeps unsaved state and error.
    harness.bar.retrySave()
    await waitFor(() => putCalls.length === 2 && harness.bar.saveError.value !== null)
    expect(harness.bar.saveError.value).toBe('Не удалось сохранить бар')

    // Next retry succeeds.
    harness.bar.retrySave()
    await waitFor(() => putCalls.length === 3 && !harness.bar.isSaving.value)
    expect(harness.bar.saveError.value).toBeNull()
    expect(harness.bar.ingredientIds.value).toEqual(['a', 'b'])

    // No-op when clean.
    harness.bar.retrySave()
    await flushMicrotasks(40)
    expect(putCalls).toHaveLength(3)

    harness.scope.stop()
  })

  it('imports guest bar via PUT, keeps guestIds intact, and recovers via retrySave on error', async () => {
    globalThis.localStorage.setItem(GUEST_BAR_STORAGE_KEY, 'gin,lime')
    const putCalls: string[][] = []

    const harness = await createBarHarness({
      barApi: {
        get: async () => okBar([]),
        put: async ({ ingredientIds }) => {
          putCalls.push([...ingredientIds])
          if (putCalls.length === 1) return failBar(500)
          return okBar(ingredientIds)
        },
      },
    })

    await waitFor(() => harness.bar.guestImportCount.value === 2)

    harness.bar.importGuestBar()
    expect(harness.bar.guestImportCount.value).toBe(0)
    expect(harness.bar.ingredientIds.value).toEqual(['gin', 'lime'])

    await waitFor(() => putCalls.length === 1 && harness.bar.saveError.value !== null)
    expect(putCalls[0]).toEqual(['gin', 'lime'])

    harness.bar.retrySave()
    await waitFor(() => putCalls.length === 2 && !harness.bar.isSaving.value)
    expect(harness.bar.saveError.value).toBeNull()
    expect(putCalls[1]).toEqual(['gin', 'lime'])
    expect(harness.bar.guestImportCount.value).toBe(0)

    // Guest bar remains untouched.
    harness.bar.switchMode('guest')
    expect(harness.bar.ingredientIds.value).toEqual(['gin', 'lime'])

    harness.scope.stop()
  })

  it('isolates mid-flight resolved PUT across account switch and lets the new user save immediately', async () => {
    const putCalls: string[][] = []
    const putA = createDeferred<BarApiResponse>()
    const putB = createDeferred<BarApiResponse>()
    let serverUser: 'u1' | 'u2' = 'u1'

    const harness = await createBarHarness({
      barApi: {
        get: async () => okBar(serverUser === 'u1' ? ['a'] : ['x']),
        put: ({ ingredientIds }) => {
          putCalls.push([...ingredientIds])
          return putCalls.length === 1 ? putA.promise : putB.promise
        },
      },
    })

    await waitFor(() => harness.bar.ingredientIds.value[0] === 'a')

    harness.bar.toggle('b')
    await waitFor(() => putCalls.length === 1)
    expect(putCalls[0]).toEqual(['a', 'b'])

    // Switch account while User A's PUT is still stuck.
    serverUser = 'u2'
    await harness.setUser(USER_B)
    await waitFor(() => harness.bar.ingredientIds.value[0] === 'x')

    // User B edits and triggers an immediate flush without waiting on User A's stuck PUT.
    harness.bar.toggle('y')
    harness.bar.switchMode('guest')
    await waitFor(() => putCalls.length === 2, 200)
    expect(putCalls[1]).toEqual(['x', 'y'])

    // User A's old PUT resolves late: must NOT overwrite User B's cache.
    putA.resolve(okBar(['a', 'b']))
    await nextTick()
    await flushMicrotasks()

    expect(harness.queryCache.getQueryData<CocktailBar>([COCKTAIL_BAR_KEY])).toEqual({
      ingredientIds: ['x', 'y'],
    })
    expect(harness.bar.saveError.value).toBeNull()

    putB.resolve(okBar(['x', 'y']))
    await waitFor(() => !harness.bar.isSaving.value)

    harness.bar.switchMode('mine')
    expect(harness.bar.ingredientIds.value).toEqual(['x', 'y'])

    harness.scope.stop()
  })

  it('does not leak a rejected mid-flight PUT error into the new user bar after account switch', async () => {
    const putA = createDeferred<BarApiResponse>()
    let serverUser: 'u1' | 'u2' = 'u1'
    let putCount = 0

    const harness = await createBarHarness({
      barApi: {
        get: async () => okBar(serverUser === 'u1' ? ['a'] : ['x']),
        put: () => {
          putCount += 1
          return putA.promise
        },
      },
    })

    await waitFor(() => harness.bar.ingredientIds.value[0] === 'a')

    harness.bar.toggle('b')
    await waitFor(() => putCount === 1)

    serverUser = 'u2'
    await harness.setUser(USER_B)
    await waitFor(() => harness.bar.ingredientIds.value[0] === 'x')

    putA.resolve(failBar(500))
    await nextTick()
    await flushMicrotasks()

    expect(harness.bar.saveError.value).toBeNull()
    expect(harness.bar.ingredientIds.value).toEqual(['x'])

    harness.scope.stop()
  })
})

import { afterEach, describe, expect, it } from 'bun:test'
import { PiniaColada, useQueryCache } from '@pinia/colada'
import { createPinia, setActivePinia } from 'pinia'
import { createApp, h } from 'vue'
import { OWNER_QUERY_KEY } from '@/composables/query-keys'
import { useOwner } from '@/stores/use-owner'
import { useUser } from '@/stores/use-user'

const realFetch = globalThis.fetch

function mountWithColada() {
  const pinia = createPinia()
  const app = createApp({ render: () => h('div') })
  app.use(pinia)
  app.use(PiniaColada)
  setActivePinia(pinia)
  return { pinia, app }
}

async function flush() {
  await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 15))
}

describe('useOwner', () => {
  afterEach(() => {
    globalThis.fetch = realFetch
  })

  it('does not cache 503 responses as null owner and retries cleanly', async () => {
    let ownerAttempt = 0
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.includes('/auth/me')) {
        return new Response(JSON.stringify({ message: 'Unauthorized' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        })
      }
      ownerAttempt += 1
      if (ownerAttempt === 1) {
        return new Response(JSON.stringify({ message: 'Unavailable' }), {
          status: 503,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response(
        JSON.stringify({
          owner: { login: 'Лешот', profileImageUrl: '/api/avatar/admin', avatarFrameId: null },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }) as unknown as typeof fetch

    const { pinia, app } = mountWithColada()
    const queryCache = useQueryCache(pinia)
    const userStore = app.runWithContext(() => useUser(pinia))
    const ownerStore = app.runWithContext(() => useOwner())
    await userStore.fetchUser()
    await flush()

    expect(ownerAttempt).toBe(1)
    expect(queryCache.getQueryData([OWNER_QUERY_KEY])).toBeUndefined()
    expect(ownerStore.owner).toBeNull()

    await queryCache.invalidateQueries({ key: [OWNER_QUERY_KEY] }, 'all')
    await flush()

    expect(ownerAttempt).toBe(2)
    expect(ownerStore.owner?.login).toBe('Лешот')
  })
})

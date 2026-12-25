import { afterEach, describe, expect, it } from 'bun:test'
import { PiniaColada } from '@pinia/colada'
import { createPinia, setActivePinia } from 'pinia'
import { createApp, h } from 'vue'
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

describe('useUser', () => {
  afterEach(() => {
    globalThis.fetch = realFetch
  })

  it('resolves 401 as guest null and initializes', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ message: 'Unauthorized' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch

    const { pinia, app } = mountWithColada()
    const store = app.runWithContext(() => useUser(pinia))
    await store.fetchUser()

    expect(store.user).toBeNull()
    expect(store.isInitialized).toBe(true)
  })

  it('does not cache 503 errors as valid guest null', async () => {
    let attempt = 0
    globalThis.fetch = (async () => {
      attempt += 1
      if (attempt === 1) {
        return new Response(JSON.stringify({ message: 'Service Unavailable' }), {
          status: 503,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response(
        JSON.stringify({
          id: 'u1',
          login: 'tester',
          role: 'USER',
          profileImageUrl: '',
          color: '#000',
          hasCustomAvatar: false,
          avatarFrameId: null,
          createdAt: '2026-01-01T00:00:00.000Z',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }) as unknown as typeof fetch

    const { pinia, app } = mountWithColada()
    const store = app.runWithContext(() => useUser(pinia))
    await store.fetchUser()

    expect(store.user).toBeUndefined()
    expect(store.isInitialized).toBe(true)

    await store.refetchUser()
    expect(store.user?.id).toBe('u1')
  })
})

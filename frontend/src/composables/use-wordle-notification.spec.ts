import { afterEach, describe, expect, it } from 'bun:test'
import { PiniaColada } from '@pinia/colada'
import { createPinia, setActivePinia } from 'pinia'
import { createApp, effectScope, h } from 'vue'
import { useWordleNotification } from '@/composables/use-wordle-notification'
import { useUser } from '@/stores/use-user'
import type { WordleNotificationStatus } from '@/lib/api'

const realFetch = globalThis.fetch

const SAMPLE_USER = {
  id: 'u1',
  login: 'tester',
  role: 'USER',
  profileImageUrl: '',
  color: '#000',
  hasCustomAvatar: false,
  avatarFrameId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
}

function makeStatus(overrides: Partial<WordleNotificationStatus> = {}): WordleNotificationStatus {
  return {
    available: true,
    connected: true,
    morningEnabled: true,
    morningTime: '12:00',
    eveningEnabled: true,
    eveningTime: '20:00',
    telegramUsername: 'wordle_user',
    ...overrides,
  }
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function createTestApp() {
  const pinia = createPinia()
  const app = createApp({ render: () => h('div') })
  app.use(pinia)
  app.use(PiniaColada)
  setActivePinia(pinia)
  return { pinia, app }
}

function flushMicrotasks(ms = 20) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

describe('useWordleNotification', () => {
  afterEach(() => {
    globalThis.fetch = realFetch
  })

  it('does not fetch when guest', async () => {
    let notifCalled = false
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/auth/me')) return jsonResponse({ message: 'Unauthorized' }, 401)
      if (url.endsWith('/wordle/notifications')) {
        notifCalled = true
        return jsonResponse(makeStatus())
      }
      return jsonResponse({ message: 'Not Found' }, 404)
    }) as unknown as typeof fetch

    const { pinia, app } = createTestApp()
    const userStore = app.runWithContext(() => useUser(pinia))
    await userStore.fetchUser()

    const scope = effectScope()
    const notif = scope.run(() => app.runWithContext(() => useWordleNotification()))!
    await flushMicrotasks()

    expect(notifCalled).toBe(false)
    expect(notif.status.value).toBeUndefined()
    expect(notif.isActive.value).toBe(false)

    scope.stop()
  })

  it('shares cache state across independent callers when toggling slots', async () => {
    let serverStatus = makeStatus()

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/auth/me')) return jsonResponse(SAMPLE_USER)
      if (url.endsWith('/wordle/notifications') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(serverStatus)
      }
      if (url.endsWith('/wordle/notifications') && init?.method === 'PATCH') {
        const patch = JSON.parse(
          typeof init.body === 'string' ? init.body : '{}',
        ) as Partial<WordleNotificationStatus>
        serverStatus = { ...serverStatus, ...patch }
        return jsonResponse(serverStatus)
      }
      return jsonResponse({ message: 'Not Found' }, 404)
    }) as unknown as typeof fetch

    const { pinia, app } = createTestApp()
    const userStore = app.runWithContext(() => useUser(pinia))
    await userStore.fetchUser()

    const scopeA = effectScope()
    const scopeB = effectScope()
    const fromWordle = scopeA.run(() => app.runWithContext(() => useWordleNotification()))!
    const fromAccount = scopeB.run(() => app.runWithContext(() => useWordleNotification()))!
    await flushMicrotasks()

    expect(fromWordle.status.value?.morningEnabled).toBe(true)
    expect(fromAccount.status.value?.morningEnabled).toBe(true)
    expect(fromWordle.isActive.value).toBe(true)

    await fromWordle.toggleSlot('morningEnabled', false)

    expect(fromWordle.status.value?.morningEnabled).toBe(false)
    expect(fromAccount.status.value?.morningEnabled).toBe(false)

    await fromAccount.toggleSlot('eveningEnabled', false)

    expect(fromWordle.status.value?.eveningEnabled).toBe(false)
    expect(fromWordle.isActive.value).toBe(false)

    scopeA.stop()
    scopeB.stop()
  })

  it('rolls back optimistic toggle when PATCH fails', async () => {
    const serverStatus = makeStatus({ morningEnabled: true })

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/auth/me')) return jsonResponse(SAMPLE_USER)
      if (url.endsWith('/wordle/notifications') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(serverStatus)
      }
      if (url.endsWith('/wordle/notifications') && init?.method === 'PATCH') {
        return jsonResponse({ message: 'Ошибка сервера' }, 500)
      }
      return jsonResponse({ message: 'Not Found' }, 404)
    }) as unknown as typeof fetch

    const { pinia, app } = createTestApp()
    const userStore = app.runWithContext(() => useUser(pinia))
    await userStore.fetchUser()

    const scope = effectScope()
    const notif = scope.run(() => app.runWithContext(() => useWordleNotification()))!
    await flushMicrotasks()

    const updated = await notif.toggleSlot('morningEnabled', false)
    expect(updated).toBeNull()
    expect(notif.status.value?.morningEnabled).toBe(true)

    scope.stop()
  })

  it('updates reminder times and syncs the shared cache', async () => {
    let serverStatus = makeStatus()

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/auth/me')) return jsonResponse(SAMPLE_USER)
      if (url.endsWith('/wordle/notifications') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(serverStatus)
      }
      if (url.endsWith('/wordle/notifications') && init?.method === 'PATCH') {
        const patch = JSON.parse(
          typeof init.body === 'string' ? init.body : '{}',
        ) as Partial<WordleNotificationStatus>
        serverStatus = { ...serverStatus, ...patch }
        return jsonResponse(serverStatus)
      }
      return jsonResponse({ message: 'Not Found' }, 404)
    }) as unknown as typeof fetch

    const { pinia, app } = createTestApp()
    const userStore = app.runWithContext(() => useUser(pinia))
    await userStore.fetchUser()

    const scope = effectScope()
    const notif = scope.run(() => app.runWithContext(() => useWordleNotification()))!
    await flushMicrotasks()

    const updated = await notif.updateTimes({ morningTime: '09:30', eveningTime: '21:15' })
    expect(updated?.morningTime).toBe('09:30')
    expect(updated?.eveningTime).toBe('21:15')
    expect(notif.status.value?.morningTime).toBe('09:30')
    expect(notif.status.value?.eveningTime).toBe('21:15')

    scope.stop()
  })
})

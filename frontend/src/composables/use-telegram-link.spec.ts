import { afterEach, describe, expect, it } from 'bun:test'
import { PiniaColada, useQueryCache } from '@pinia/colada'
import { createPinia, setActivePinia } from 'pinia'
import { createApp, effectScope, h } from 'vue'
import {
  WEATHER_NOTIFICATION_QUERY_KEY,
  WORDLE_NOTIFICATION_QUERY_KEY,
} from '@/composables/query-keys'
import { useTelegramLink } from '@/composables/use-telegram-link'
import { AccountPlatform } from '@/lib/api'
import { useUser } from '@/stores/use-user'
import type { WeatherNotificationStatus, WordleNotificationStatus } from '@/lib/api'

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

function flushMicrotasks(ms = 10) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

describe('useTelegramLink', () => {
  afterEach(() => {
    globalThis.fetch = realFetch
  })

  it('loads linked accounts for a logged-in user and detects Telegram', async () => {
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/auth/me')) return jsonResponse(SAMPLE_USER)
      if (url.endsWith('/auth/accounts')) {
        return jsonResponse([
          { platform: AccountPlatform.TWITCH, platformLogin: 'tw_user' },
          { platform: AccountPlatform.TELEGRAM, platformLogin: 'tg_user' },
        ])
      }
      return jsonResponse({ message: 'Not Found' }, 404)
    }) as unknown as typeof fetch

    const { pinia, app } = createTestApp()
    const userStore = app.runWithContext(() => useUser(pinia))
    await userStore.fetchUser()

    const scope = effectScope()
    const link = scope.run(() => app.runWithContext(() => useTelegramLink()))!
    await flushMicrotasks(25)

    expect(link.accounts.value).toHaveLength(2)
    expect(link.hasTelegramAccount.value).toBe(true)

    scope.stop()
  })

  it('does not fetch accounts when guest', async () => {
    let accountsCalled = false
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/auth/me')) return jsonResponse({ message: 'Unauthorized' }, 401)
      if (url.endsWith('/auth/accounts')) {
        accountsCalled = true
        return jsonResponse([])
      }
      return jsonResponse({ message: 'Not Found' }, 404)
    }) as unknown as typeof fetch

    const { pinia, app } = createTestApp()
    const userStore = app.runWithContext(() => useUser(pinia))
    await userStore.fetchUser()

    const scope = effectScope()
    const link = scope.run(() => app.runWithContext(() => useTelegramLink()))!
    await flushMicrotasks(25)

    expect(accountsCalled).toBe(false)
    expect(link.accounts.value).toEqual([])
    expect(link.hasTelegramAccount.value).toBe(false)

    scope.stop()
  })

  it('polls after starting deep-link and stops once connected', async () => {
    let accountsCalls = 0
    let connected = false

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/auth/me')) return jsonResponse(SAMPLE_USER)
      if (url.endsWith('/auth/accounts')) {
        accountsCalls += 1
        if (accountsCalls >= 2) {
          connected = true
          return jsonResponse([{ platform: AccountPlatform.TELEGRAM, platformLogin: 'tg_user' }])
        }
        return jsonResponse([{ platform: AccountPlatform.TWITCH, platformLogin: 'tw_user' }])
      }
      if (url.endsWith('/telegram/notifications/link') && init?.method === 'POST') {
        return jsonResponse({ url: 'https://t.me/test_bot?start=abc123' }, 201)
      }
      return jsonResponse({ message: 'Not Found' }, 404)
    }) as unknown as typeof fetch

    const { pinia, app } = createTestApp()
    const userStore = app.runWithContext(() => useUser(pinia))
    await userStore.fetchUser()

    let onConnectedCalls = 0
    const scope = effectScope()
    const link = scope.run(() =>
      app.runWithContext(() =>
        useTelegramLink({
          pollIntervalMs: 15,
          pollTimeoutMs: 500,
        }),
      ),
    )!
    await flushMicrotasks(25)

    const started = await link.startTelegramLinking({
      isConnected: () => connected,
      onConnected: () => {
        onConnectedCalls += 1
      },
    })

    expect(started).toBe(true)
    expect(link.isLinking.value).toBe(true)

    await flushMicrotasks(60)

    expect(link.isLinking.value).toBe(false)
    expect(onConnectedCalls).toBe(1)
    expect(link.hasTelegramAccount.value).toBe(true)

    scope.stop()
  })

  it('stops polling when scope is disposed', async () => {
    let accountsCalls = 0
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/auth/me')) return jsonResponse(SAMPLE_USER)
      if (url.endsWith('/auth/accounts')) {
        accountsCalls += 1
        return jsonResponse([])
      }
      if (url.endsWith('/telegram/notifications/link') && init?.method === 'POST') {
        return jsonResponse({ url: 'https://t.me/test_bot?start=abc123' }, 201)
      }
      return jsonResponse({ message: 'Not Found' }, 404)
    }) as unknown as typeof fetch

    const { pinia, app } = createTestApp()
    const userStore = app.runWithContext(() => useUser(pinia))
    await userStore.fetchUser()

    const scope = effectScope()
    const link = scope.run(() =>
      app.runWithContext(() =>
        useTelegramLink({
          pollIntervalMs: 15,
          pollTimeoutMs: 500,
        }),
      ),
    )!
    await flushMicrotasks(20)

    await link.startTelegramLinking({ isConnected: () => false })
    expect(link.isLinking.value).toBe(true)

    scope.stop()
    expect(link.isLinking.value).toBe(false)

    const callsAtDispose = accountsCalls
    await flushMicrotasks(50)
    expect(accountsCalls).toBe(callsAtDispose)
  })

  it('disconnects Telegram notifications and clears cached notification connection flags', async () => {
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/auth/me')) return jsonResponse(SAMPLE_USER)
      if (url.endsWith('/auth/accounts')) return jsonResponse([])
      if (url.endsWith('/telegram/notifications') && init?.method === 'DELETE') {
        return jsonResponse({ ok: true })
      }
      return jsonResponse({ message: 'Not Found' }, 404)
    }) as unknown as typeof fetch

    const { pinia, app } = createTestApp()
    const userStore = app.runWithContext(() => useUser(pinia))
    await userStore.fetchUser()

    const queryCache = app.runWithContext(() => useQueryCache())
    queryCache.setQueryData<WordleNotificationStatus>([WORDLE_NOTIFICATION_QUERY_KEY, 'u1'], {
      available: true,
      connected: true,
      morningEnabled: true,
      morningTime: '12:00',
      eveningEnabled: true,
      eveningTime: '20:00',
      telegramUsername: 'bot_user',
    })
    queryCache.setQueryData<WeatherNotificationStatus>([WEATHER_NOTIFICATION_QUERY_KEY, 'u1'], {
      available: true,
      connected: true,
      telegramUsername: 'bot_user',
      enabled: true,
      extended: false,
      sendTime: '08:00',
      cityId: 1,
      cityName: 'Москва',
      region: 'Москва',
      timezone: 'Europe/Moscow',
      utcOffset: 'UTC+3',
    })

    const scope = effectScope()
    const link = scope.run(() =>
      app.runWithContext(() => useTelegramLink({ fetchAccounts: false })),
    )!

    const ok = await link.disconnectTelegram()
    expect(ok).toBe(true)

    expect(
      queryCache.getQueryData<WordleNotificationStatus>([WORDLE_NOTIFICATION_QUERY_KEY, 'u1'])
        ?.connected,
    ).toBe(false)
    expect(
      queryCache.getQueryData<WeatherNotificationStatus>([WEATHER_NOTIFICATION_QUERY_KEY, 'u1'])
        ?.connected,
    ).toBe(false)

    scope.stop()
  })

  it('unlinks an OAuth account and removes it from the shared cache', async () => {
    let deleteCalled = false
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/auth/me')) return jsonResponse(SAMPLE_USER)
      if (url.endsWith('/auth/accounts')) {
        return jsonResponse(
          deleteCalled
            ? [{ platform: AccountPlatform.TWITCH, platformLogin: 'tw_user' }]
            : [
                { platform: AccountPlatform.TWITCH, platformLogin: 'tw_user' },
                { platform: AccountPlatform.TELEGRAM, platformLogin: 'tg_user' },
              ],
        )
      }
      if (url.endsWith(`/auth/accounts/${AccountPlatform.TELEGRAM}`) && init?.method === 'DELETE') {
        deleteCalled = true
        return jsonResponse({ ok: true })
      }
      return jsonResponse({ message: 'Not Found' }, 404)
    }) as unknown as typeof fetch

    const { pinia, app } = createTestApp()
    const userStore = app.runWithContext(() => useUser(pinia))
    await userStore.fetchUser()

    const scope = effectScope()
    const link = scope.run(() => app.runWithContext(() => useTelegramLink()))!
    await flushMicrotasks(25)

    expect(link.hasTelegramAccount.value).toBe(true)
    const ok = await link.unlinkAccount(AccountPlatform.TELEGRAM)
    expect(ok).toBe(true)
    expect(link.hasTelegramAccount.value).toBe(false)
    expect(link.accounts.value).toHaveLength(1)

    scope.stop()
  })
})

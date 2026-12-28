import { afterEach, describe, expect, it } from 'bun:test'
import { PiniaColada } from '@pinia/colada'
import { createPinia, setActivePinia } from 'pinia'
import { createApp, effectScope, h } from 'vue'
import { formatMergeResultSummary, useAccountMerge } from '@/composables/use-account-merge'
import { AccountPlatform } from '@/lib/api'
import { ROUTER_PATHS } from '@/router/router-paths'
import { resolveMergeReturnUrl } from '@/stores/use-account-merge-dialog'
import { useUser } from '@/stores/use-user'
import type { PendingAccountMerge } from '@/lib/api'

const realFetch = globalThis.fetch

const USER_A = {
  id: 'user-a',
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
  id: 'user-b',
  login: 'alice_gh',
}

const PENDING_MERGE: PendingAccountMerge = {
  triggerPlatform: AccountPlatform.GITHUB,
  expiresAt: '2026-12-28T18:30:00.000Z',
  current: {
    id: 'user-a',
    login: 'alice',
    profileImageUrl: '',
    avatarFrameId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    accounts: [{ platform: AccountPlatform.TELEGRAM, platformLogin: 'alice_tg' }],
    stats: {
      ratingsCount: 3,
      likesCount: 1,
      suggestionsCount: 0,
      wordleGamesCount: 2,
      cocktailBarCount: 1,
      hasTelegramNotifications: true,
      unlockedFramesCount: 1,
    },
  },
  other: {
    id: 'user-b',
    login: 'alice_gh',
    profileImageUrl: '',
    avatarFrameId: null,
    createdAt: '2026-02-01T00:00:00.000Z',
    accounts: [{ platform: AccountPlatform.GITHUB, platformLogin: 'alice-dev' }],
    stats: {
      ratingsCount: 1,
      likesCount: 0,
      suggestionsCount: 0,
      wordleGamesCount: 4,
      cocktailBarCount: 0,
      hasTelegramNotifications: false,
      unlockedFramesCount: 0,
    },
  },
  conflicts: {
    platforms: [],
    overlappingRatings: 0,
    overlappingLikes: 0,
    overlappingWordleGames: 0,
    bothHaveTelegramNotifications: false,
  },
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

function flushMicrotasks(ms = 15) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

describe('useAccountMerge', () => {
  afterEach(() => {
    globalThis.fetch = realFetch
  })

  it('loads pending merge preview and confirms switching to the chosen target account', async () => {
    let activeUser = USER_A
    let confirmBody: unknown = null

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET')

      if (url.endsWith('/auth/me')) return jsonResponse(activeUser)
      if (url.endsWith('/auth/merge/pending') && method === 'GET') {
        return jsonResponse({ pending: activeUser.id === 'user-a' ? PENDING_MERGE : null })
      }
      if (url.endsWith('/auth/merge/confirm') && method === 'POST') {
        confirmBody = typeof init?.body === 'string' ? JSON.parse(init.body) : null
        activeUser = USER_B
        return jsonResponse({
          user: USER_B,
          result: {
            accountsMoved: 1,
            accountsDropped: 0,
            likesMoved: 1,
            likesDropped: 0,
            ratingsMoved: 3,
            ratingsDropped: 0,
            suggestionsMoved: 0,
            wordleGamesMoved: 2,
            wordleGamesDropped: 0,
          },
        })
      }
      return jsonResponse({ message: 'Not Found' }, 404)
    }) as unknown as typeof fetch

    const { pinia, app } = createTestApp()
    const userStore = app.runWithContext(() => useUser(pinia))
    await userStore.fetchUser()

    const scope = effectScope()
    const merge = scope.run(() => app.runWithContext(() => useAccountMerge()))!
    await flushMicrotasks(25)

    expect(merge.pending.value?.other.id).toBe('user-b')

    const confirmed = await merge.confirmMerge('user-b')

    expect(confirmBody).toEqual({ targetUserId: 'user-b' })
    expect(confirmed?.user.id).toBe('user-b')
    expect(userStore.user?.id).toBe('user-b')
    expect(merge.pending.value).toBeNull()

    scope.stop()
  })

  it('cancels pending merge and clears cached preview', async () => {
    let cancelled = false

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET')

      if (url.endsWith('/auth/me')) return jsonResponse(USER_A)
      if (url.endsWith('/auth/merge/pending') && method === 'GET') {
        return jsonResponse({ pending: cancelled ? null : PENDING_MERGE })
      }
      if (url.endsWith('/auth/merge/pending') && method === 'DELETE') {
        cancelled = true
        return jsonResponse({ success: true })
      }
      return jsonResponse({ message: 'Not Found' }, 404)
    }) as unknown as typeof fetch

    const { pinia, app } = createTestApp()
    const userStore = app.runWithContext(() => useUser(pinia))
    await userStore.fetchUser()

    const scope = effectScope()
    const merge = scope.run(() => app.runWithContext(() => useAccountMerge()))!
    await flushMicrotasks(25)
    expect(merge.pending.value).not.toBeNull()

    const ok = await merge.cancelMerge()

    expect(ok).toBe(true)
    expect(cancelled).toBe(true)
    expect(merge.pending.value).toBeNull()

    scope.stop()
  })

  it('clears stale pending cache when confirm fails with a 4xx error', async () => {
    let pendingState: PendingAccountMerge | null = PENDING_MERGE

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET')

      if (url.endsWith('/auth/me')) return jsonResponse(USER_A)
      if (url.endsWith('/auth/merge/pending') && method === 'GET') {
        return jsonResponse({ pending: pendingState })
      }
      if (url.endsWith('/auth/merge/confirm') && method === 'POST') {
        pendingState = null
        return jsonResponse({ message: 'Сессия объединения истекла' }, 400)
      }
      return jsonResponse({ message: 'Not Found' }, 404)
    }) as unknown as typeof fetch

    const { pinia, app } = createTestApp()
    const userStore = app.runWithContext(() => useUser(pinia))
    await userStore.fetchUser()

    const scope = effectScope()
    const merge = scope.run(() => app.runWithContext(() => useAccountMerge()))!
    await flushMicrotasks(25)
    expect(merge.pending.value).not.toBeNull()

    const result = await merge.confirmMerge('user-a')

    expect(result).toBeNull()
    expect(merge.pending.value).toBeNull()

    scope.stop()
  })

  it('reports isInitialLoading while query has not yet resolved', async () => {
    let resolvePending!: (value: Response) => void
    const pendingPromise = new Promise<Response>((resolve) => {
      resolvePending = resolve
    })

    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/auth/me')) return jsonResponse(USER_A)
      if (url.endsWith('/auth/merge/pending')) return await pendingPromise
      return jsonResponse({ message: 'Not Found' }, 404)
    }) as unknown as typeof fetch

    const { pinia, app } = createTestApp()
    const userStore = app.runWithContext(() => useUser(pinia))
    await userStore.fetchUser()

    const scope = effectScope()
    const merge = scope.run(() => app.runWithContext(() => useAccountMerge()))!

    expect(merge.isInitialLoading.value).toBe(true)

    resolvePending(jsonResponse({ pending: null }))
    await flushMicrotasks(25)

    expect(merge.isInitialLoading.value).toBe(false)
    expect(merge.pending.value).toBeNull()

    scope.stop()
  })

  it('formats merge summary in Russian plural forms', () => {
    expect(
      formatMergeResultSummary({
        accountsMoved: 1,
        accountsDropped: 0,
        likesMoved: 2,
        likesDropped: 0,
        ratingsMoved: 5,
        ratingsDropped: 0,
        suggestionsMoved: 0,
        wordleGamesMoved: 3,
        wordleGamesDropped: 0,
      }),
    ).toBe('Перенесено: 1 сервис входа, 5 оценок, 2 лайка, 3 игры Вордли.')
  })

  it('falls back to /db/suggestion for non-AppLayout or external return URLs', () => {
    expect(resolveMergeReturnUrl('/wordle')).toBe('/wordle')
    expect(resolveMergeReturnUrl('/db/games?page=2')).toBe('/db/games?page=2')
    expect(resolveMergeReturnUrl('/')).toBe(ROUTER_PATHS.dbSuggestion)
    expect(resolveMergeReturnUrl('/pc')).toBe(ROUTER_PATHS.dbSuggestion)
    expect(resolveMergeReturnUrl('/auth/callback/github')).toBe(ROUTER_PATHS.dbSuggestion)
    expect(resolveMergeReturnUrl('https://evil.example')).toBe(ROUTER_PATHS.dbSuggestion)
    expect(resolveMergeReturnUrl('//evil.example')).toBe(ROUTER_PATHS.dbSuggestion)
    expect(resolveMergeReturnUrl(null)).toBe(ROUTER_PATHS.dbSuggestion)
  })
})

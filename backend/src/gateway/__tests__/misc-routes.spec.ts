import { describe, expect, it, mock } from 'bun:test'
import { createTestGateway } from '@backend/__tests__/helpers/gateway-stub'
import type { GatewayUser } from '@backend/gateway/auth'

const USER: GatewayUser = {
  id: 'user-1',
  login: 'le-xot',
  role: 'USER',
  profileImageUrl: '',
  color: '#000000',
  hasCustomAvatar: false,
  avatarFrameId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
}

const ADMIN: GatewayUser = { ...USER, role: 'ADMIN' }

function build(user: GatewayUser | null, overrides = {}) {
  return createTestGateway({
    auth: { resolve: async () => user },
    ...overrides,
  })
}

function request(path: string, init: RequestInit = {}, cookie = true) {
  const headers = new Headers(init.headers)
  if (cookie && !headers.has('cookie')) headers.set('cookie', 'token=jwt')
  return new Request(`http://localhost${path}`, { ...init, headers })
}

describe('health', () => {
  it('reports ok without auth', async () => {
    const response = await build(null).handle(request('/health', {}, false))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'ok' })
  })

  it('reports live without hitting rate limit or readiness check', async () => {
    const hit = mock(async () => ({ allowed: true, retryAfterSeconds: 0 }))
    const isReady = mock(async () => false)
    const gateway = build(null, {
      health: { isReady },
      rateLimit: { hit },
    })

    const response = await gateway.handle(request('/health/live', {}, false))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'ok' })
    expect(hit).not.toHaveBeenCalled()
    expect(isReady).not.toHaveBeenCalled()
  })

  it('reports ready without hitting rate limit when dependencies are healthy', async () => {
    const hit = mock(async () => ({ allowed: true, retryAfterSeconds: 0 }))
    const gateway = build(null, {
      health: { isReady: async () => true },
      rateLimit: { hit },
    })

    const response = await gateway.handle(request('/health/ready', {}, false))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'ok' })
    expect(hit).not.toHaveBeenCalled()
  })

  it('returns 503 ApiErrorDto when readiness fails or draining', async () => {
    const gateway = build(null, {
      health: { isReady: async () => false },
    })

    const response = await gateway.handle(request('/health/ready', {}, false))

    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({
      statusCode: 503,
      error: 'Service Unavailable',
    })
  })
})

describe('users', () => {
  it('returns the public owner profile without auth', async () => {
    const gateway = build(null, {
      users: {
        getAll: async () => [],
        getOwner: async () => ({
          login: 'Лешот',
          profileImageUrl: '/api/avatar/admin-1?t=1',
          avatarFrameId: 'admin',
        }),
        getById: async () => null,
        getAccounts: async () => [],
        remove: async () => {},
        merge: async () => {
          throw new Error('not used')
        },
      },
    })

    const response = await gateway.handle(request('/users/owner', {}, false))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      owner: {
        login: 'Лешот',
        profileImageUrl: '/api/avatar/admin-1?t=1',
        avatarFrameId: 'admin',
      },
    })
  })

  it('returns null owner when no admin exists', async () => {
    const response = await build(null).handle(request('/users/owner', {}, false))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ owner: null })
  })

  it('requires admin auth for GET /users and returns embedded accounts', async () => {
    const sampleUser = { ...ADMIN, accounts: [] }
    const makeGateway = (user: GatewayUser | null) =>
      createTestGateway({
        auth: { resolve: async () => user },
        users: {
          getAll: async () => [sampleUser],
          getOwner: async () => null,
          getById: async () => null,
          getAccounts: async () => [],
          remove: async () => {},
          merge: async () => {
            throw new Error('not used')
          },
        },
      })

    const guestRes = await makeGateway(null).handle(request('/users', {}, false))
    expect(guestRes.status).toBe(401)

    const userRes = await makeGateway(USER).handle(request('/users'))
    expect(userRes.status).toBe(403)

    const adminRes = await makeGateway(ADMIN).handle(request('/users'))
    expect(adminRes.status).toBe(200)
    expect(await adminRes.json()).toEqual([sampleUser])
  })

  it('returns 404 for an unknown user', async () => {
    const response = await build(ADMIN).handle(request('/users/missing'))

    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({ statusCode: 404 })
  })

  it('forbids a non-admin from merging users', async () => {
    const response = await build(USER).handle(
      request('/users/a/merge', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sourceUserId: 'b' }),
      }),
    )

    expect(response.status).toBe(403)
  })

  it('merges users for an admin and answers 201', async () => {
    const merge = mock(async () => ({
      accountsMoved: 1,
      accountsDropped: 0,
      likesMoved: 0,
      likesDropped: 0,
      ratingsMoved: 0,
      ratingsDropped: 0,
      suggestionsMoved: 0,
      wordleGamesMoved: 0,
      wordleGamesDropped: 0,
    }))
    const gateway = createTestGateway({
      auth: { resolve: async () => ADMIN },
      users: {
        getAll: async () => [],
        getOwner: async () => null,
        getById: async () => null,
        getAccounts: async () => [],
        remove: async () => {},
        merge: merge,
      },
    })

    const response = await gateway.handle(
      request('/users/a/merge', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sourceUserId: 'b' }),
      }),
    )

    expect(response.status).toBe(201)
    expect(merge).toHaveBeenCalledWith('a', 'b')
  })

  it('re-issues the admin session cookie when merging into the admin own account', async () => {
    const issueToken = mock(async () => 'fresh-admin-jwt')
    const gateway = createTestGateway({
      auth: { resolve: async () => ADMIN },
      users: {
        getAll: async () => [],
        getOwner: async () => null,
        getById: async () => null,
        getAccounts: async () => [],
        remove: async () => {},
        merge: async () => ({
          accountsMoved: 1,
          accountsDropped: 0,
          likesMoved: 0,
          likesDropped: 0,
          ratingsMoved: 0,
          ratingsDropped: 0,
          suggestionsMoved: 0,
          wordleGamesMoved: 0,
          wordleGamesDropped: 0,
        }),
        issueToken,
      },
    })

    const response = await gateway.handle(
      request(`/users/${ADMIN.id}/merge`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sourceUserId: 'b' }),
      }),
    )

    expect(response.status).toBe(201)
    expect(issueToken).toHaveBeenCalledWith(ADMIN.id)
    expect(response.headers.getSetCookie().join(';')).toContain('token=fresh-admin-jwt')
  })
})

describe('limits', () => {
  it('forbids listing limits for a non-admin', async () => {
    const response = await build(USER).handle(request('/limits'))

    expect(response.status).toBe(403)
  })

  it('lists limits for an admin', async () => {
    const list = mock(async () => [{ name: 'SUGGESTION' as const, quantity: 7 }])
    const gateway = createTestGateway({
      auth: { resolve: async () => ADMIN },
      limits: { list, change: async (input) => input },
    })

    const response = await gateway.handle(request('/limits'))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([{ name: 'SUGGESTION', quantity: 7 }])
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('forbids a non-admin', async () => {
    const response = await build(USER).handle(
      request('/limits', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'SUGGESTION', quantity: 5 }),
      }),
    )

    expect(response.status).toBe(403)
  })

  it('updates the limit for an admin', async () => {
    const change = mock(async (input: { name: string; quantity: number }) => input)
    const gateway = createTestGateway({
      auth: { resolve: async () => ADMIN },
      limits: { list: async () => [], change: change as never },
    })

    const response = await gateway.handle(
      request('/limits', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'SUGGESTION', quantity: 5 }),
      }),
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ name: 'SUGGESTION', quantity: 5 })
    expect(change).toHaveBeenCalledWith({ name: 'SUGGESTION', quantity: 5 })
  })
})

describe('twir', () => {
  const body = JSON.stringify({ userId: 'u1', link: 'https://example.com' })

  it('rejects a request without the api key', async () => {
    const gateway = createTestGateway({ twirApiKey: 'secret' })

    const response = await gateway.handle(
      request('/twir/suggestion', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      }),
    )

    expect(response.status).toBe(401)
  })

  it('accepts a request with the right api key', async () => {
    const gateway = createTestGateway({
      twirApiKey: 'secret',
      twir: { createSuggestion: async () => ({ title: 'Paprika', genre: 'ANIME' }) },
    })

    const response = await gateway.handle(
      request('/twir/suggestion', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': 'secret' },
        body,
      }),
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ title: 'Paprika', genre: 'ANIME' })
  })

  it('rejects a link that is not an absolute http(s) url', async () => {
    const gateway = createTestGateway({ twirApiKey: 'secret' })

    for (const link of ['notaurl', 'javascript:alert(1)', 'https://nodot']) {
      const response = await gateway.handle(
        request('/twir/suggestion', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': 'secret' },
          body: JSON.stringify({ userId: 'u1', link }),
        }),
      )

      expect(response.status).toBe(400)
    }
  })

  it('rejects everything when the key is not configured', async () => {
    const gateway = createTestGateway({ twirApiKey: undefined })

    const response = await gateway.handle(
      request('/twir/suggestion', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': '' },
        body,
      }),
    )

    expect(response.status).toBe(401)
  })
})

describe('suggestions', () => {
  it('creates a suggestion for a regular user', async () => {
    const create = mock(async () => ({ title: 'Paprika', genre: 'ANIME' as const }))
    const gateway = createTestGateway({
      auth: { resolve: async () => USER },
      suggestions: {
        list: async () => [],
        create: create,
        remove: async () => {},
        getRules: async () => [],
        setRule: async (genre, permission) => ({ genre, permission }),
      },
    })

    const response = await gateway.handle(
      request('/suggestions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ link: 'https://example.com' }),
      }),
    )

    expect(response.status).toBe(200)
    expect(create).toHaveBeenCalledWith({ link: 'https://example.com', userId: USER.id })
  })

  it('rejects deleting a suggestion without a session', async () => {
    const response = await build(null).handle(
      request('/suggestions/1', { method: 'DELETE' }, false),
    )

    expect(response.status).toBe(401)
  })

  it('returns suggestion rules publicly', async () => {
    const getRules = mock(async () => [
      { genre: 'ANIME' as const, permission: false },
      { genre: 'GAME' as const, permission: true },
    ])
    const gateway = createTestGateway({
      auth: { resolve: async () => null },
      suggestions: {
        list: async () => [],
        create: async () => ({ title: '', genre: 'GAME' }),
        remove: async () => {},
        getRules,
        setRule: async (genre, permission) => ({ genre, permission }),
      },
    })

    const response = await gateway.handle(request('/suggestions/rules', {}, false))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([
      { genre: 'ANIME', permission: false },
      { genre: 'GAME', permission: true },
    ])
    expect(getRules).toHaveBeenCalledTimes(1)
  })

  it('requires admin auth for PATCH /suggestions/rules', async () => {
    const setRule = mock(async (genre, permission) => ({ genre, permission }))
    const makeGateway = (user: GatewayUser | null) =>
      createTestGateway({
        auth: { resolve: async () => user },
        suggestions: {
          list: async () => [],
          create: async () => ({ title: '', genre: 'GAME' }),
          remove: async () => {},
          getRules: async () => [],
          setRule,
        },
      })
    const body = JSON.stringify({ genre: 'ANIME', permission: false })
    const init = {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body,
    }

    expect(
      (await makeGateway(null).handle(request('/suggestions/rules', init, false))).status,
    ).toBe(401)
    expect((await makeGateway(USER).handle(request('/suggestions/rules', init))).status).toBe(403)
    expect(setRule).not.toHaveBeenCalled()

    const adminRes = await makeGateway(ADMIN).handle(request('/suggestions/rules', init))
    expect(adminRes.status).toBe(200)
    expect(await adminRes.json()).toEqual({ genre: 'ANIME', permission: false })
    expect(setRule).toHaveBeenCalledWith('ANIME', false)
  })
})

import { describe, expect, it, mock } from 'bun:test'
import { createTestGateway } from '@backend/__tests__/helpers/gateway-stub'
import type { GatewayUser } from '@backend/gateway/auth'

const USER: GatewayUser = {
  id: 'user-1',
  login: 'viewer',
  role: 'USER',
  profileImageUrl: '',
  color: '#000000',
  hasCustomAvatar: false,
  avatarFrameId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
}

const ADMIN: GatewayUser = { ...USER, role: 'ADMIN' }

function build(user: GatewayUser | null, overrides = {}) {
  return createTestGateway({ auth: { resolve: async () => user }, ...overrides })
}

function request(path: string, init: RequestInit = {}, cookie = true) {
  const headers = new Headers(init.headers)
  if (cookie && !headers.has('cookie')) headers.set('cookie', 'token=jwt')
  return new Request(`http://localhost${path}`, { ...init, headers })
}

describe('artifacts gateway', () => {
  it('enforces rate limit before checking auth or touching domain on GET and DELETE', async () => {
    const resolve = mock(async () => ADMIN)
    const list = mock(async () => ({ artifacts: [], cursor: null, listComplete: true }))
    const remove = mock(async (id: string) => ({ deleted: true, id }))
    const gateway = createTestGateway({
      auth: { resolve },
      rateLimit: { hit: async () => ({ allowed: false, retryAfterSeconds: 12 }) },
      artifacts: { list, remove },
    })

    const getResponse = await gateway.handle(request('/artifacts'))
    expect(getResponse.status).toBe(429)
    expect(getResponse.headers.get('retry-after')).toBe('12')

    const deleteResponse = await gateway.handle(
      request('/artifacts/demo-1234', { method: 'DELETE' }),
    )
    expect(deleteResponse.status).toBe(429)
    expect(deleteResponse.headers.get('retry-after')).toBe('12')

    expect(resolve).not.toHaveBeenCalled()
    expect(list).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
  })

  it('rejects unauthenticated and non-admin callers without calling the domain', async () => {
    const list = mock(async () => ({ artifacts: [], cursor: null, listComplete: true }))
    const remove = mock(async (id: string) => ({ deleted: true, id }))
    const overrides = { artifacts: { list, remove } }

    expect((await build(null, overrides).handle(request('/artifacts', {}, false))).status).toBe(401)
    expect(
      (
        await build(null, overrides).handle(
          request('/artifacts/demo-1234', { method: 'DELETE' }, false),
        )
      ).status,
    ).toBe(401)
    expect((await build(USER, overrides).handle(request('/artifacts'))).status).toBe(403)
    expect(
      (await build(USER, overrides).handle(request('/artifacts/demo-1234', { method: 'DELETE' })))
        .status,
    ).toBe(403)

    expect(list).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
  })

  it('lists artifacts for an admin and forwards query params', async () => {
    const list = mock(async () => ({
      artifacts: [
        {
          id: 'demo-1234',
          url: 'https://artifacts.le-xot.dev/a/demo-1234',
          title: 'Demo report',
          contentType: 'text/html; charset=utf-8',
          sizeBytes: 1024,
          etag: '"abc"',
          createdAt: '2026-12-09T21:20:32.512Z',
          updatedAt: '2026-12-09T21:20:32.512Z',
          expiresAt: null,
        },
      ],
      cursor: 'cursor-2',
      listComplete: false,
    }))
    const gateway = build(ADMIN, {
      artifacts: {
        list,
        remove: async (id: string) => ({ deleted: true, id }),
      },
    })

    const response = await gateway.handle(request('/artifacts?limit=20&cursor=cursor-1'))

    expect(response.status).toBe(200)
    expect(list).toHaveBeenCalledWith({ limit: 20, cursor: 'cursor-1' })
    expect(await response.json()).toMatchObject({
      cursor: 'cursor-2',
      listComplete: false,
      artifacts: [{ id: 'demo-1234', title: 'Demo report' }],
    })
  })

  it('rejects out-of-range limit query param and invalid delete id', async () => {
    const list = mock(async () => ({ artifacts: [], cursor: null, listComplete: true }))
    const remove = mock(async (id: string) => ({ deleted: true, id }))
    const gateway = build(ADMIN, { artifacts: { list, remove } })

    expect((await gateway.handle(request('/artifacts?limit=999'))).status).toBe(400)
    expect(
      (await gateway.handle(request('/artifacts/INVALID_ID!', { method: 'DELETE' }))).status,
    ).toBe(400)
    expect(list).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
  })

  it('deletes an artifact for an admin', async () => {
    const remove = mock(async (id: string) => ({ deleted: true, id }))
    const gateway = build(ADMIN, {
      artifacts: {
        list: async () => ({ artifacts: [], cursor: null, listComplete: true }),
        remove,
      },
    })

    const response = await gateway.handle(request('/artifacts/demo-1234', { method: 'DELETE' }))

    expect(response.status).toBe(200)
    expect(remove).toHaveBeenCalledWith('demo-1234')
    expect(await response.json()).toEqual({ deleted: true, id: 'demo-1234' })
  })
})

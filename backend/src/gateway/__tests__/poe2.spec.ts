import { describe, expect, it, mock } from 'bun:test'
import { Poe2EventType } from '@gmdb/contract'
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

const ADMIN: GatewayUser = {
  ...USER,
  id: 'admin-1',
  login: 'le-xot',
  role: 'ADMIN',
}

function jsonRequest(
  path: string,
  method: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  return new Request(`http://localhost${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
}

describe('poe2 gateway', () => {
  it('serves public overview without auth', async () => {
    const gateway = createTestGateway()
    const response = await gateway.handle(new Request('http://localhost/poe2/overview'))

    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      profile: { isLive: boolean }
      stats: { deathCount: number }
    }
    expect(body.profile.isLive).toBe(false)
    expect(body.stats.deathCount).toBe(0)
  })

  it('protects /poe2/ingest with x-api-key', async () => {
    const ingestEvents = mock(async () => ({ received: 1, inserted: 1 }))
    const gateway = createTestGateway({
      poe2IngestKey: 'secret-key',
      poe2: {
        getOverview: async () => {
          throw new Error('unused')
        },
        ingestEvents,
        updateProfile: async () => {
          throw new Error('unused')
        },
        resetEvents: async () => {},
      },
    })

    const payload = {
      events: [
        {
          type: Poe2EventType.DEATH,
          occurredAt: '2026-12-11T19:15:00.000Z',
          characterName: 'Lexot',
          zoneName: 'Clearfell',
          fingerprint: 'fp-1',
        },
      ],
    }

    const unauth = await gateway.handle(jsonRequest('/poe2/ingest', 'POST', payload))
    expect(unauth.status).toBe(401)
    expect(ingestEvents).not.toHaveBeenCalled()

    const ok = await gateway.handle(
      jsonRequest('/poe2/ingest', 'POST', payload, { 'x-api-key': 'secret-key' }),
    )
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ received: 1, inserted: 1 })
    expect(ingestEvents).toHaveBeenCalledTimes(1)
  })

  it('restricts profile patch and events reset to admins', async () => {
    const resetEvents = mock(async () => {})
    const userGateway = createTestGateway({
      auth: { resolve: async () => USER },
      poe2: {
        getOverview: async () => {
          throw new Error('unused')
        },
        ingestEvents: async () => ({ received: 0, inserted: 0 }),
        updateProfile: async () => {
          throw new Error('unused')
        },
        resetEvents,
      },
    })

    const forbidden = await userGateway.handle(
      jsonRequest('/poe2/events', 'DELETE', undefined, { cookie: 'token=jwt' }),
    )
    expect(forbidden.status).toBe(403)
    expect(resetEvents).not.toHaveBeenCalled()

    const adminGateway = createTestGateway({
      auth: { resolve: async () => ADMIN },
      poe2: {
        getOverview: async () => {
          throw new Error('unused')
        },
        ingestEvents: async () => ({ received: 0, inserted: 0 }),
        updateProfile: async () => {
          throw new Error('unused')
        },
        resetEvents,
      },
    })

    const ok = await adminGateway.handle(
      jsonRequest('/poe2/events', 'DELETE', undefined, { cookie: 'token=jwt' }),
    )
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ success: true })
    expect(resetEvents).toHaveBeenCalledTimes(1)
  })
})

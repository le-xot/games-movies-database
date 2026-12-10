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

    const whitespaceFp = await gateway.handle(
      jsonRequest(
        '/poe2/ingest',
        'POST',
        { events: [{ ...payload.events[0], fingerprint: '   ' }] },
        { 'x-api-key': 'secret-key' },
      ),
    )
    expect(whitespaceFp.status).toBe(400)
    expect(ingestEvents).not.toHaveBeenCalled()

    const ok = await gateway.handle(
      jsonRequest('/poe2/ingest', 'POST', payload, { 'x-api-key': 'secret-key' }),
    )
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ received: 1, inserted: 1 })
    expect(ingestEvents).toHaveBeenCalledTimes(1)

    const disabledGateway = createTestGateway({ poe2IngestKey: undefined })
    const closed = await disabledGateway.handle(
      jsonRequest('/poe2/ingest', 'POST', payload, { 'x-api-key': '' }),
    )
    expect(closed.status).toBe(401)
  })

  it('restricts profile patch and events reset to admins and validates profile URLs', async () => {
    const resetEvents = mock(async () => {})
    const profileView = {
      leagueName: 'Conquerors of Wraeclast (1.0)',
      releaseAt: '2026-12-11T19:00:00.000Z',
      characterName: 'Lexot',
      characterClass: 'duelist',
      ascendancy: 'slayer',
      buildName: 'Bleed Cyclone',
      buildUrl: 'https://pobb.in/abc',
      poeNinjaUrl: null,
      note: null,
      currentLevel: 0,
      currentZone: null,
      currentZoneId: null,
      currentAreaLevel: null,
      lastEventAt: null,
      isLive: false,
    }
    const updateProfile = mock(async () => profileView)

    const anonGateway = createTestGateway({
      auth: { resolve: async () => null },
      poe2: {
        getOverview: async () => {
          throw new Error('unused')
        },
        ingestEvents: async () => ({ received: 0, inserted: 0 }),
        updateProfile,
        resetEvents,
      },
    })
    const anonPatch = await anonGateway.handle(
      jsonRequest('/poe2/profile', 'PATCH', { buildName: 'Test' }),
    )
    expect(anonPatch.status).toBe(401)

    const userGateway = createTestGateway({
      auth: { resolve: async () => USER },
      poe2: {
        getOverview: async () => {
          throw new Error('unused')
        },
        ingestEvents: async () => ({ received: 0, inserted: 0 }),
        updateProfile,
        resetEvents,
      },
    })

    const forbiddenPatch = await userGateway.handle(
      jsonRequest('/poe2/profile', 'PATCH', { buildName: 'Test' }, { cookie: 'token=jwt' }),
    )
    expect(forbiddenPatch.status).toBe(403)

    const forbiddenDelete = await userGateway.handle(
      jsonRequest('/poe2/events', 'DELETE', undefined, { cookie: 'token=jwt' }),
    )
    expect(forbiddenDelete.status).toBe(403)
    expect(updateProfile).not.toHaveBeenCalled()
    expect(resetEvents).not.toHaveBeenCalled()

    const adminGateway = createTestGateway({
      auth: { resolve: async () => ADMIN },
      poe2: {
        getOverview: async () => {
          throw new Error('unused')
        },
        ingestEvents: async () => ({ received: 0, inserted: 0 }),
        updateProfile,
        resetEvents,
      },
    })

    const badUrl = await adminGateway.handle(
      jsonRequest(
        '/poe2/profile',
        'PATCH',
        { buildUrl: 'javascript:alert(1)' },
        { cookie: 'token=jwt' },
      ),
    )
    expect(badUrl.status).toBe(400)
    expect(updateProfile).not.toHaveBeenCalled()

    const okPatch = await adminGateway.handle(
      jsonRequest(
        '/poe2/profile',
        'PATCH',
        { buildName: 'Bleed Cyclone', buildUrl: 'https://pobb.in/abc' },
        { cookie: 'token=jwt' },
      ),
    )
    expect(okPatch.status).toBe(200)
    expect(await okPatch.json()).toEqual(profileView)
    expect(updateProfile).toHaveBeenCalledTimes(1)

    const okDelete = await adminGateway.handle(
      jsonRequest('/poe2/events', 'DELETE', undefined, { cookie: 'token=jwt' }),
    )
    expect(okDelete.status).toBe(200)
    expect(await okDelete.json()).toEqual({ success: true })
    expect(resetEvents).toHaveBeenCalledTimes(1)
  })
})

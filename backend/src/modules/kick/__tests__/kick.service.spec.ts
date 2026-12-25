import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test'
import { BadGatewayError, ServiceUnavailableError, UnauthorizedError } from '@backend/utils/errors'
import { KickService } from '../kick.service'

describe('KickService', () => {
  let service: KickService
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    service = new KickService({
      clientId: 'kick-id',
      clientSecret: 'kick-secret',
      callbackUrl: 'http://localhost:5173/auth/callback/kick',
    })
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it('throws UnauthorizedError when Kick rejects an OAuth code with 400', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve(new Response('invalid code', { status: 400 })),
    ) as any

    await expect(service.getAuthorizationCode('expired-code', 'verifier')).rejects.toThrow(
      UnauthorizedError,
    )
  })

  it('throws BadGatewayError when Kick token endpoint fails with 5xx', async () => {
    globalThis.fetch = mock(() => Promise.resolve(new Response('upstream', { status: 502 }))) as any

    await expect(service.getAuthorizationCode('code', 'verifier')).rejects.toThrow(BadGatewayError)
  })

  it('throws UnauthorizedError when Kick user fetch returns 401', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve(new Response('unauthorized', { status: 401 })),
    ) as any

    await expect(service.getKickUser('bad-token')).rejects.toThrow(UnauthorizedError)
  })

  it('throws BadGatewayError when Kick returns empty user list', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve(
        new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    ) as any

    await expect(service.getKickUser('valid-token')).rejects.toThrow(BadGatewayError)
  })

  it('throws ServiceUnavailableError when credentials are missing', async () => {
    const unconfigured = new KickService({ clientId: undefined, clientSecret: undefined })

    await expect(unconfigured.getAuthorizationCode('code', 'verifier')).rejects.toThrow(
      ServiceUnavailableError,
    )
  })

  it('passes an AbortSignal timeout on Kick API requests', async () => {
    const fetchMock = mock(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            data: [{ user_id: 7, name: 'kickuser', email: 'a@b.c', profile_picture: '' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    globalThis.fetch = fetchMock as any

    const user = await service.getKickUser('tok')

    expect(user.user_id).toBe(7)
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('throws BadGatewayError on network failure or malformed JSON', async () => {
    globalThis.fetch = mock(() => Promise.reject(new TypeError('network down'))) as any
    await expect(service.getKickUser('tok')).rejects.toThrow(BadGatewayError)
    await expect(service.getAuthorizationCode('code', 'verifier')).rejects.toThrow(BadGatewayError)

    globalThis.fetch = mock(() => Promise.resolve(new Response('not-json', { status: 200 }))) as any
    await expect(service.getKickUser('tok')).rejects.toThrow(BadGatewayError)
  })
})

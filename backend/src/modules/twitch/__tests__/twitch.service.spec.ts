import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test'
import { BadGatewayError, ServiceUnavailableError, UnauthorizedError } from '@backend/utils/errors'
import { TwitchService } from '../twitch.service'

describe('TwitchService', () => {
  let service: TwitchService
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    service = new TwitchService({
      clientId: 'twitch-id',
      clientSecret: 'twitch-secret',
      callbackUrl: 'http://localhost:5173/auth/callback/twitch',
    })
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it('throws UnauthorizedError when Twitch rejects an OAuth code with 400', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve(new Response('invalid code', { status: 400 })),
    ) as any

    await expect(service.getAuthorizationCode('expired-code')).rejects.toThrow(UnauthorizedError)
  })

  it('throws BadGatewayError when Twitch token endpoint fails with 5xx', async () => {
    globalThis.fetch = mock(() => Promise.resolve(new Response('upstream', { status: 503 }))) as any

    await expect(service.getAuthorizationCode('code')).rejects.toThrow(BadGatewayError)
  })

  it('throws UnauthorizedError when Twitch user fetch returns 401', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve(new Response('unauthorized', { status: 401 })),
    ) as any

    await expect(service.getTwitchUser('bad-token')).rejects.toThrow(UnauthorizedError)
  })

  it('throws BadGatewayError when Twitch returns empty user list', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve(
        new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    ) as any

    await expect(service.getTwitchUser('valid-token')).rejects.toThrow(BadGatewayError)
  })

  it('throws ServiceUnavailableError when credentials are missing', async () => {
    const unconfigured = new TwitchService({ clientId: undefined, clientSecret: undefined })

    await expect(unconfigured.getAuthorizationCode('code')).rejects.toThrow(ServiceUnavailableError)
    await expect(unconfigured.getTwitchUser('token')).rejects.toThrow(ServiceUnavailableError)
  })

  it('sends app token credentials in form body instead of URL query with timeout signal', async () => {
    const fetchMock = mock(() =>
      Promise.resolve(
        new Response(JSON.stringify({ access_token: 'app-tok', expires_in: 3600 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    )
    globalThis.fetch = fetchMock as any

    const token = await service.getAppAccessToken()

    expect(token).toBe('app-tok')
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://id.twitch.tv/oauth2/token')
    expect(url).not.toContain('twitch-secret')
    expect(init.body).toContain('client_secret=twitch-secret')
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('deduplicates concurrent getAppAccessToken calls and wraps network errors in BadGatewayError', async () => {
    const fetchMock = mock(() =>
      Promise.resolve(
        new Response(JSON.stringify({ access_token: 'shared-tok', expires_in: 3600 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    )
    globalThis.fetch = fetchMock as any

    const tokens = await Promise.all([service.getAppAccessToken(), service.getAppAccessToken()])
    expect(tokens).toEqual(['shared-tok', 'shared-tok'])
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const fresh = new TwitchService({ clientId: 'id', clientSecret: 'sec' })
    globalThis.fetch = mock(() => Promise.reject(new TypeError('timeout'))) as any
    await expect(fresh.getTwitchUser('tok')).rejects.toThrow(BadGatewayError)
    await expect(fresh.getAppAccessToken()).rejects.toThrow(BadGatewayError)
  })
})

import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test'
import { BadGatewayError, ServiceUnavailableError, UnauthorizedError } from '@backend/utils/errors'
import { GitHubService } from '../github.service'

function stubFetch(handler: () => Promise<Response>) {
  const fetchMock = mock(handler)
  globalThis.fetch = fetchMock as unknown as typeof fetch
  return fetchMock
}

function readFormBody(body: RequestInit['body']): URLSearchParams {
  if (body instanceof URLSearchParams) return body
  if (typeof body === 'string') return new URLSearchParams(body)
  throw new Error(`Expected string or URLSearchParams request body, got ${typeof body}`)
}

describe('GitHubService', () => {
  let service: GitHubService
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    service = new GitHubService({
      clientId: 'github-id',
      clientSecret: 'github-secret',
      callbackUrl: 'http://localhost:5173/auth/callback/github',
    })
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it('exchanges an authorization code with PKCE verifier and returns the access token', async () => {
    const fetchMock = stubFetch(() =>
      Promise.resolve(
        new Response(JSON.stringify({ access_token: 'gho_token' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    )

    const token = await service.getAuthorizationCode('auth-code', 'pkce-verifier')

    expect(token).toBe('gho_token')
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://github.com/login/oauth/access_token')
    expect((init.headers as Record<string, string>)['Accept']).toBe('application/json')
    expect((init.headers as Record<string, string>)['User-Agent']).toBeTruthy()
    expect(init.signal).toBeInstanceOf(AbortSignal)
    const body = readFormBody(init.body)
    expect(body.get('client_id')).toBe('github-id')
    expect(body.get('client_secret')).toBe('github-secret')
    expect(body.get('code')).toBe('auth-code')
    expect(body.get('code_verifier')).toBe('pkce-verifier')
    expect(body.get('redirect_uri')).toBe('http://localhost:5173/auth/callback/github')
  })

  it('throws UnauthorizedError when GitHub returns HTTP 200 with bad_verification_code', async () => {
    stubFetch(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            error: 'bad_verification_code',
            error_description: 'The code passed is incorrect or expired.',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )

    await expect(service.getAuthorizationCode('expired-code', 'verifier')).rejects.toThrow(
      UnauthorizedError,
    )
  })

  it.each(['unverified_user_email', 'invalid_grant'])(
    'throws UnauthorizedError when GitHub returns HTTP 200 with %s',
    async (errorCode) => {
      stubFetch(() =>
        Promise.resolve(
          new Response(JSON.stringify({ error: errorCode }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        ),
      )

      await expect(service.getAuthorizationCode('code', 'verifier')).rejects.toThrow(
        UnauthorizedError,
      )
    },
  )

  it('throws BadGatewayError when GitHub rate-limits token exchange with 429', async () => {
    stubFetch(() => Promise.resolve(new Response('rate limited', { status: 429 })))

    await expect(service.getAuthorizationCode('code', 'verifier')).rejects.toThrow(BadGatewayError)
  })

  it('throws BadGatewayError when fetch rejects on timeout or network error', async () => {
    stubFetch(() => Promise.reject(new DOMException('timed out', 'TimeoutError')))

    await expect(service.getAuthorizationCode('code', 'verifier')).rejects.toThrow(BadGatewayError)
    await expect(service.getGitHubUser('tok')).rejects.toThrow(BadGatewayError)
  })

  it('throws BadGatewayError when GitHub returns malformed or null JSON', async () => {
    stubFetch(() => Promise.resolve(new Response('not-json', { status: 200 })))
    await expect(service.getAuthorizationCode('code', 'verifier')).rejects.toThrow(BadGatewayError)

    stubFetch(() =>
      Promise.resolve(
        new Response('null', { status: 200, headers: { 'content-type': 'application/json' } }),
      ),
    )
    await expect(service.getGitHubUser('tok')).rejects.toThrow(BadGatewayError)
  })

  it('omits redirect_uri when callbackUrl is explicitly undefined in config', async () => {
    const noCallback = new GitHubService({
      clientId: 'github-id',
      clientSecret: 'github-secret',
      callbackUrl: undefined,
    })
    const fetchMock = stubFetch(() =>
      Promise.resolve(
        new Response(JSON.stringify({ access_token: 'gho_token' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    )

    await noCallback.getAuthorizationCode('auth-code', 'pkce-verifier')

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    const body = readFormBody(init.body)
    expect(body.get('code')).toBe('auth-code')
    expect(body.has('redirect_uri')).toBe(false)
  })

  it('throws BadGatewayError when GitHub returns HTTP 200 with an upstream config error', async () => {
    stubFetch(() =>
      Promise.resolve(
        new Response(JSON.stringify({ error: 'incorrect_client_credentials' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    )

    await expect(service.getAuthorizationCode('code', 'verifier')).rejects.toThrow(BadGatewayError)
  })

  it('throws UnauthorizedError when GitHub rejects an OAuth code with 400', async () => {
    stubFetch(() => Promise.resolve(new Response('invalid code', { status: 400 })))

    await expect(service.getAuthorizationCode('expired-code', 'verifier')).rejects.toThrow(
      UnauthorizedError,
    )
  })

  it('throws BadGatewayError when GitHub token endpoint fails with 5xx', async () => {
    stubFetch(() => Promise.resolve(new Response('upstream', { status: 502 })))

    await expect(service.getAuthorizationCode('code', 'verifier')).rejects.toThrow(BadGatewayError)
  })

  it('throws BadGatewayError when GitHub omits access_token', async () => {
    stubFetch(() =>
      Promise.resolve(
        new Response(JSON.stringify({}), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    )

    await expect(service.getAuthorizationCode('code', 'verifier')).rejects.toThrow(BadGatewayError)
  })

  it('throws UnauthorizedError when GitHub user fetch returns 401', async () => {
    stubFetch(() => Promise.resolve(new Response('unauthorized', { status: 401 })))

    await expect(service.getGitHubUser('bad-token')).rejects.toThrow(UnauthorizedError)
  })

  it('throws BadGatewayError when GitHub returns incomplete user payload', async () => {
    stubFetch(() =>
      Promise.resolve(
        new Response(JSON.stringify({ id: 1 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    )

    await expect(service.getGitHubUser('valid-token')).rejects.toThrow(BadGatewayError)
  })

  it('throws ServiceUnavailableError when credentials are missing', async () => {
    const unconfigured = new GitHubService({ clientId: undefined, clientSecret: undefined })

    await expect(unconfigured.getAuthorizationCode('code', 'verifier')).rejects.toThrow(
      ServiceUnavailableError,
    )
  })

  it('fetches GitHub user with required API headers and AbortSignal timeout', async () => {
    const fetchMock = stubFetch(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            id: 42,
            login: 'octocat',
            avatar_url: 'https://avatars.githubusercontent.com/u/42?v=4',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )

    const user = await service.getGitHubUser('tok')

    expect(user).toEqual({
      id: 42,
      login: 'octocat',
      avatar_url: 'https://avatars.githubusercontent.com/u/42?v=4',
    })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.github.com/user')
    const headers = init.headers as Record<string, string>
    expect(headers['Authorization']).toBe('Bearer tok')
    expect(headers['Accept']).toBe('application/vnd.github+json')
    expect(headers['User-Agent']).toBeTruthy()
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })
})

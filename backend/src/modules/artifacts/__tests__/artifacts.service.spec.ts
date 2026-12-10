import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { ArtifactsService } from '@backend/modules/artifacts/artifacts.service'
import {
  BadGatewayError,
  BadRequestError,
  NotFoundError,
  ServiceUnavailableError,
} from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'

const SAMPLE_ARTIFACT = {
  id: 't3-code-artifacts-ak4xe7kz',
  url: 'https://artifacts.le-xot.dev/a/t3-code-artifacts-ak4xe7kz',
  title: 'Живой пайплайн артефактов',
  contentType: 'text/html; charset=utf-8',
  sizeBytes: 7488,
  etag: '"f7f9879cc3af4f50"',
  createdAt: '2026-12-09T21:20:32.512Z',
  updatedAt: '2026-12-09T21:20:32.512Z',
  expiresAt: null,
}

let spies: ReturnType<typeof spyOn>[] = []

function silenceLogger() {
  const warn = spyOn(Logger.prototype, 'warn').mockImplementation(() => {})
  const error = spyOn(Logger.prototype, 'error').mockImplementation(() => {})
  spies.push(warn, error)
  return { warn, error }
}

afterEach(() => {
  for (const spy of spies) spy.mockRestore()
  spies = []
})

describe('ArtifactsService', () => {
  it('throws 503 with distinct messages when token or URL is missing/invalid', async () => {
    const fetchMock = mock(async () => new Response('{}'))
    const noToken = new ArtifactsService(
      { baseUrl: 'https://artifacts.le-xot.dev', apiToken: null },
      fetchMock,
    )
    const emptyUrl = new ArtifactsService({ baseUrl: '', apiToken: 'tok' }, fetchMock)
    const badUrl = new ArtifactsService({ baseUrl: 'ftp://bad', apiToken: 'tok' }, fetchMock)

    await expect(noToken.list()).rejects.toThrow('ARTIFACTS_API_TOKEN')
    await expect(noToken.remove('valid-id-123')).rejects.toBeInstanceOf(ServiceUnavailableError)
    await expect(emptyUrl.list()).rejects.toThrow('ARTIFACTS_API_URL')
    await expect(badUrl.list()).rejects.toThrow('ARTIFACTS_API_URL')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('lists artifacts with bearer auth, redirect:error, and pagination params', async () => {
    const fetchMock = mock(async (_url: string, _init?: RequestInit) =>
      Response.json({
        artifacts: [SAMPLE_ARTIFACT],
        cursor: 'next-cursor',
        listComplete: false,
      }),
    )
    const service = new ArtifactsService(
      { baseUrl: 'https://artifacts.le-xot.dev/', apiToken: 'secret-token' },
      fetchMock,
    )

    const result = await service.list({ limit: 25, cursor: 'abc' })

    expect(result).toEqual({
      artifacts: [SAMPLE_ARTIFACT],
      cursor: 'next-cursor',
      listComplete: false,
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('https://artifacts.le-xot.dev/api/artifacts?limit=25&cursor=abc')
    expect(init?.method).toBe('GET')
    expect(init?.redirect).toBe('error')
    expect((init?.headers as Record<string, string>)?.Authorization).toBe('Bearer secret-token')
  })

  it('normalizes cursor and listComplete edge cases', async () => {
    const completeWithCursor = new ArtifactsService(
      { baseUrl: 'https://artifacts.le-xot.dev', apiToken: 'tok' },
      async () =>
        Response.json({
          artifacts: [SAMPLE_ARTIFACT],
          cursor: 'stale-cursor',
          listComplete: true,
        }),
    )
    expect(await completeWithCursor.list()).toEqual({
      artifacts: [SAMPLE_ARTIFACT],
      cursor: null,
      listComplete: true,
    })

    const emptyCursor = new ArtifactsService(
      { baseUrl: 'https://artifacts.le-xot.dev', apiToken: 'tok' },
      async () =>
        Response.json({
          artifacts: [SAMPLE_ARTIFACT],
          cursor: '   ',
          listComplete: false,
        }),
    )
    expect(await emptyCursor.list()).toEqual({
      artifacts: [SAMPLE_ARTIFACT],
      cursor: null,
      listComplete: true,
    })
  })

  it('drops items with invalid ids or foreign origins and logs a warning', async () => {
    const { warn } = silenceLogger()
    const service = new ArtifactsService(
      { baseUrl: 'https://artifacts.le-xot.dev', apiToken: 'tok' },
      async () =>
        Response.json({
          artifacts: [
            SAMPLE_ARTIFACT,
            { ...SAMPLE_ARTIFACT, id: 'evil-origin', url: 'https://evil.example/a/evil-origin' },
            { ...SAMPLE_ARTIFACT, id: 'bad-path', url: 'https://artifacts.le-xot.dev/not-a/x' },
            { ...SAMPLE_ARTIFACT, id: '../bad-id' },
            { broken: true },
          ],
          cursor: null,
          listComplete: true,
        }),
    )

    const result = await service.list()
    expect(result.artifacts).toEqual([SAMPLE_ARTIFACT])
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('maps upstream 401/500, malformed JSON/structure, and network errors to BadGatewayError', async () => {
    silenceLogger()

    const unauthorized = new ArtifactsService(
      { baseUrl: 'https://artifacts.le-xot.dev', apiToken: 'bad' },
      async () => new Response('Unauthorized', { status: 401 }),
    )
    await expect(unauthorized.list()).rejects.toBeInstanceOf(BadGatewayError)

    const broken = new ArtifactsService(
      { baseUrl: 'https://artifacts.le-xot.dev', apiToken: 'tok' },
      async () => new Response('boom', { status: 500 }),
    )
    await expect(broken.list()).rejects.toBeInstanceOf(BadGatewayError)

    const badJson = new ArtifactsService(
      { baseUrl: 'https://artifacts.le-xot.dev', apiToken: 'tok' },
      async () => new Response('not-json', { status: 200 }),
    )
    await expect(badJson.list()).rejects.toBeInstanceOf(BadGatewayError)

    const badShape = new ArtifactsService(
      { baseUrl: 'https://artifacts.le-xot.dev', apiToken: 'tok' },
      async () => Response.json({ artifacts: null }),
    )
    await expect(badShape.list()).rejects.toBeInstanceOf(BadGatewayError)

    const offline = new ArtifactsService(
      { baseUrl: 'https://artifacts.le-xot.dev', apiToken: 'tok' },
      async () => {
        throw new Error('ECONNREFUSED')
      },
    )
    await expect(offline.list()).rejects.toBeInstanceOf(BadGatewayError)
  })

  it('validates artifact id, sends DELETE with redirect:error, and verifies upstream confirmation', async () => {
    const fetchMock = mock(async (_url: string, _init?: RequestInit) =>
      Response.json({ deleted: true, id: 'my-report-1234' }),
    )
    const service = new ArtifactsService(
      { baseUrl: 'https://artifacts.le-xot.dev', apiToken: 'secret-token' },
      fetchMock,
    )

    await expect(service.remove('../evil')).rejects.toBeInstanceOf(BadRequestError)
    expect(fetchMock).not.toHaveBeenCalled()

    const result = await service.remove('MY-REPORT-1234')
    expect(result).toEqual({ deleted: true, id: 'my-report-1234' })

    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('https://artifacts.le-xot.dev/api/artifacts/my-report-1234')
    expect(init?.method).toBe('DELETE')
    expect(init?.redirect).toBe('error')
  })

  it('handles 404, auth/5xx errors, and unconfirmed bodies on delete', async () => {
    silenceLogger()

    const notFound = new ArtifactsService(
      { baseUrl: 'https://artifacts.le-xot.dev', apiToken: 'tok' },
      async () => Response.json({ error: 'Artifact not found' }, { status: 404 }),
    )
    await expect(notFound.remove('missing-artifact-1234')).rejects.toBeInstanceOf(NotFoundError)

    const unauthorized = new ArtifactsService(
      { baseUrl: 'https://artifacts.le-xot.dev', apiToken: 'tok' },
      async () => new Response('Unauthorized', { status: 401 }),
    )
    await expect(unauthorized.remove('valid-artifact-1234')).rejects.toBeInstanceOf(BadGatewayError)

    const serverErr = new ArtifactsService(
      { baseUrl: 'https://artifacts.le-xot.dev', apiToken: 'tok' },
      async () => new Response('Internal Error', { status: 500 }),
    )
    await expect(serverErr.remove('valid-artifact-1234')).rejects.toBeInstanceOf(BadGatewayError)

    const unconfirmed = new ArtifactsService(
      { baseUrl: 'https://artifacts.le-xot.dev', apiToken: 'tok' },
      async () => Response.json({ deleted: false, id: 'valid-artifact-1234' }),
    )
    await expect(unconfirmed.remove('valid-artifact-1234')).rejects.toBeInstanceOf(BadGatewayError)

    const nonJson = new ArtifactsService(
      { baseUrl: 'https://artifacts.le-xot.dev', apiToken: 'tok' },
      async () => new Response('<html>oops</html>', { status: 200 }),
    )
    await expect(nonJson.remove('valid-artifact-1234')).rejects.toBeInstanceOf(BadGatewayError)
  })
})

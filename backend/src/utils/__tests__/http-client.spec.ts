import { afterEach, describe, expect, it, mock } from 'bun:test'
import { HttpRequestError, Singleflight, fetchJson, fetchText } from '../http-client'

describe('Singleflight', () => {
  it('deduplicates concurrent calls under the same key', async () => {
    const sf = new Singleflight<string, number>()
    let runs = 0
    const { promise: gate, resolve } = Promise.withResolvers<number>()

    const task = () => {
      runs += 1
      return gate
    }

    const p1 = sf.run('k', task)
    const p2 = sf.run('k', task)
    resolve(42)

    expect(await Promise.all([p1, p2])).toEqual([42, 42])
    expect(runs).toBe(1)
  })

  it('clears the key after rejection so subsequent calls retry', async () => {
    const sf = new Singleflight<string, string>()
    let attempt = 0

    await expect(
      sf.run('k', async () => {
        attempt += 1
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')

    const result = await sf.run('k', async () => {
      attempt += 1
      return 'ok'
    })

    expect(result).toBe('ok')
    expect(attempt).toBe(2)
  })

  it('turns a synchronous throw into a rejected promise and clears the key', async () => {
    const sf = new Singleflight<string, string>()

    await expect(
      sf.run('sync', () => {
        throw new Error('sync boom')
      }),
    ).rejects.toThrow('sync boom')

    expect(await sf.run('sync', async () => 'recovered')).toBe('recovered')
  })
})

describe('fetchJson / fetchText', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it('returns parsed JSON and attaches AbortSignal timeout', async () => {
    const fetchMock = mock(async () => Response.json({ hello: 'world' }))
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const result = await fetchJson<{ hello: string }>('https://example.com/data', {
      headers: { Accept: 'application/json' },
      timeoutMs: 5000,
    })

    expect(result).toEqual({ hello: 'world' })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://example.com/data')
    expect(init.headers).toEqual({ Accept: 'application/json' })
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('supports minimal mock responses without text() or status', async () => {
    globalThis.fetch = mock(async () => ({
      ok: true,
      json: async () => ({ id: 1 }),
    })) as unknown as typeof fetch

    expect(await fetchJson('https://example.com/minimal')).toEqual({ id: 1 })
  })

  it('throws HttpRequestError with status and truncated body on HTTP error', async () => {
    const longBody = 'x'.repeat(500)
    globalThis.fetch = mock(
      async () => new Response(longBody, { status: 502 }),
    ) as unknown as typeof fetch

    try {
      await fetchJson('https://example.com/fail')
      throw new Error('expected throw')
    } catch (error) {
      expect(error).toBeInstanceOf(HttpRequestError)
      const err = error as HttpRequestError
      expect(err.status).toBe(502)
      expect(err.bodyText.length).toBe(300)
      expect(err.isHttpError).toBe(true)
      expect(err.isNetworkError).toBe(false)
      expect(err.isInvalidJson).toBe(false)
    }
  })

  it('throws HttpRequestError with isInvalidJson on malformed JSON', async () => {
    globalThis.fetch = mock(
      async () => new Response('not json', { status: 200 }),
    ) as unknown as typeof fetch

    try {
      await fetchJson('https://example.com/bad-json')
      throw new Error('expected throw')
    } catch (error) {
      expect(error).toBeInstanceOf(HttpRequestError)
      const err = error as HttpRequestError
      expect(err.status).toBe(200)
      expect(err.isHttpError).toBe(false)
      expect(err.isInvalidJson).toBe(true)
      expect(err.isNetworkError).toBe(false)
    }
  })

  it('throws HttpRequestError with isNetworkError on network failure or timeout', async () => {
    globalThis.fetch = mock(async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch

    try {
      await fetchText('https://example.com/net-fail')
      throw new Error('expected throw')
    } catch (error) {
      expect(error).toBeInstanceOf(HttpRequestError)
      const err = error as HttpRequestError
      expect(err.status).toBeNull()
      expect(err.isHttpError).toBe(false)
      expect(err.isNetworkError).toBe(true)
      expect(err.isInvalidJson).toBe(false)
    }
  })

  it('returns plain text with fetchText', async () => {
    const fetchImpl = mock(async () => new Response('<html>ok</html>', { status: 200 }))
    expect(
      await fetchText('https://example.com/page', {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).toBe('<html>ok</html>')
  })

  it('classifies mid-body timeout from response.json() as a network error', async () => {
    globalThis.fetch = mock(async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new DOMException('timed out', 'TimeoutError')
      },
    })) as unknown as typeof fetch

    try {
      await fetchJson('https://example.com/stalled-json')
      throw new Error('expected throw')
    } catch (error) {
      expect(error).toBeInstanceOf(HttpRequestError)
      const err = error as HttpRequestError
      expect(err.status).toBe(200)
      expect(err.isHttpError).toBe(false)
      expect(err.isNetworkError).toBe(true)
      expect(err.isInvalidJson).toBe(false)
    }
  })

  it('wraps mid-body timeout from response.text() as HttpRequestError network error', async () => {
    globalThis.fetch = mock(async () => ({
      ok: true,
      status: 200,
      text: async () => {
        throw new DOMException('timed out', 'TimeoutError')
      },
    })) as unknown as typeof fetch

    try {
      await fetchText('https://example.com/stalled-text')
      throw new Error('expected throw')
    } catch (error) {
      expect(error).toBeInstanceOf(HttpRequestError)
      const err = error as HttpRequestError
      expect(err.status).toBe(200)
      expect(err.isHttpError).toBe(false)
      expect(err.isNetworkError).toBe(true)
      expect(err.isInvalidJson).toBe(false)
    }
  })
})

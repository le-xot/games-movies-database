import { describe, expect, it, mock } from 'bun:test'
import { LlmService } from '@backend/modules/llm/llm.service'

describe('LlmService', () => {
  it('returns null when config is incomplete', async () => {
    const fetchMock = mock(() => Promise.resolve(new Response('{}')))
    const service = new LlmService({
      baseUrl: 'https://llm.example/v1',
      apiKey: null,
      model: 'deepseek-chat',
      fetch: fetchMock as unknown as typeof fetch,
    })

    expect(service.isConfigured()).toBe(false)
    expect(await service.complete([{ role: 'user', content: 'hi' }])).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('calls /chat/completions with auth, session header and returns trimmed content', async () => {
    let capturedUrl = ''
    let capturedHeaders: Record<string, string> = {}
    let capturedBody: Record<string, unknown> = {}

    const fetchMock = mock(async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = url instanceof Request ? url.url : url.toString()
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>
      if (typeof init?.body !== 'string') {
        throw new Error(`Expected string JSON request body, got ${typeof init?.body}`)
      }
      capturedBody = JSON.parse(init.body) as Record<string, unknown>
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '  Екб: −4°, снег, бери шапку!  ' } }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    })

    const service = new LlmService({
      baseUrl: 'https://opencode.ai/zen/go/v1/',
      apiKey: 'sk-test',
      model: 'deepseek-v4.1-flash',
      reasoningEffort: 'low',
      fetch: fetchMock as unknown as typeof fetch,
    })

    const text = await service.complete([{ role: 'user', content: 'weather' }], {
      maxTokens: 160,
      temperature: 0.8,
      sessionId: 'weather-user-1',
    })

    expect(text).toBe('Екб: −4°, снег, бери шапку!')
    expect(capturedUrl).toBe('https://opencode.ai/zen/go/v1/chat/completions')
    expect(capturedHeaders.Authorization).toBe('Bearer sk-test')
    expect(capturedHeaders['x-opencode-session']).toBe('weather-user-1')
    expect(capturedBody.model).toBe('deepseek-v4.1-flash')
    expect(capturedBody.reasoning_effort).toBe('low')
    expect(capturedBody.max_tokens).toBe(160)
  })

  it('returns null on HTTP error or malformed payload', async () => {
    const errorFetch = mock(() => Promise.resolve(new Response('rate limited', { status: 429 })))
    const service = new LlmService({
      baseUrl: 'https://llm.example/v1',
      apiKey: 'sk-test',
      model: 'm1',
      fetch: errorFetch as unknown as typeof fetch,
    })

    expect(await service.complete([{ role: 'user', content: 'hi' }])).toBeNull()

    const emptyFetch = mock(() =>
      Promise.resolve(new Response(JSON.stringify({ choices: [] }), { status: 200 })),
    )
    const emptyService = new LlmService({
      baseUrl: 'https://llm.example/v1',
      apiKey: 'sk-test',
      model: 'm1',
      fetch: emptyFetch as unknown as typeof fetch,
    })

    expect(await emptyService.complete([{ role: 'user', content: 'hi' }])).toBeNull()
  })
})

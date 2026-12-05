import { describe, expect, it } from 'bun:test'
import { createTestGateway } from '@backend/__tests__/helpers/gateway-stub'
import { createHttpServer } from '@backend/server/http'

const ALLOWED_ORIGIN = 'https://le-xot.dev'
const CORS_ORIGINS = [ALLOWED_ORIGIN, 'http://localhost:5173']

function server() {
  return createHttpServer(createTestGateway(), {
    corsOrigins: CORS_ORIGINS,
    production: true,
  })
}

async function get(path: string, headers: Record<string, string> = {}) {
  return await server().handle(new Request(`http://localhost${path}`, { headers }))
}

describe('HTTP layer', () => {
  it('serves gateway routes under /api', async () => {
    const response = await get('/api/auth/me')

    expect(response.status).toBe(401)
    expect(await response.json()).toMatchObject({ statusCode: 401 })
  })

  it('does not expose gateway routes outside /api', async () => {
    const response = await get('/auth/me')

    expect(response.status).toBe(404)
  })

  it('answers an unknown /api route with the JSON error envelope', async () => {
    const response = await get('/api/nope')

    expect(response.status).toBe(404)
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(await response.json()).toMatchObject({ statusCode: 404, error: 'Not Found' })
  })

  it('answers a wrong method on an /api route with the JSON error envelope', async () => {
    const response = await server().handle(
      new Request('http://localhost/api/records', { method: 'PUT' }),
    )

    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({ statusCode: 404, error: 'Not Found' })
  })

  it('sets security headers on every response', async () => {
    const response = await get('/api/auth/me')

    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('x-frame-options')).toBe('DENY')
    expect(response.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
    expect(response.headers.get('cross-origin-opener-policy')).toBe('same-origin')
    expect(response.headers.get('content-security-policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    )
  })

  it('omits CSP outside production', async () => {
    const app = createHttpServer(createTestGateway(), {
      corsOrigins: CORS_ORIGINS,
      production: false,
    })

    const response = await app.handle(new Request('http://localhost/api/auth/me'))

    expect(response.headers.get('content-security-policy')).toBeNull()
    expect(response.headers.get('x-frame-options')).toBe('DENY')
  })

  it('allows a configured origin with credentials', async () => {
    const response = await get('/api/auth/me', { origin: ALLOWED_ORIGIN })

    expect(response.headers.get('access-control-allow-origin')).toBe(ALLOWED_ORIGIN)
    expect(response.headers.get('access-control-allow-credentials')).toBe('true')
  })

  it('does not allow an unknown origin', async () => {
    const response = await get('/api/auth/me', { origin: 'https://evil.example' })

    expect(response.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('answers preflight requests', async () => {
    const response = await server().handle(
      new Request('http://localhost/api/auth/me', {
        method: 'OPTIONS',
        headers: {
          origin: ALLOWED_ORIGIN,
          'access-control-request-method': 'GET',
          'access-control-request-headers': 'content-type',
        },
      }),
    )

    expect(response.status).toBe(204)
    expect(response.headers.get('access-control-allow-origin')).toBe(ALLOWED_ORIGIN)
    expect(response.headers.get('access-control-allow-methods')).toContain('GET')
    expect(response.headers.get('access-control-allow-headers')).toContain('content-type')
    expect(response.headers.get('access-control-max-age')).toBe('600')
  })

  it('validates numeric path params over real Bun.serve RequestParams without 500', async () => {
    const app = server()
    const listening = app.listen({ port: 0, hostname: '127.0.0.1' })

    try {
      const port = listening.server?.port
      expect(port).toBeDefined()

      const response = await fetch(`http://127.0.0.1:${port}/api/likes/123`, {
        method: 'DELETE',
      })

      // Без авторизации роут должен дойти до auth-гарда (401), а не упасть с 500 на парсинге params.
      expect(response.status).toBe(401)
    } finally {
      await app.stop(true)
    }
  })
})

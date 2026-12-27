import { describe, expect, it } from 'bun:test'
import { createTestGateway } from '@backend/__tests__/helpers/gateway-stub'
import { createHttpServer } from '@backend/server/http'
import { createMetricsCollector } from '@backend/server/metrics'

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

  it('rejects cross-origin and subdomain mutating /api requests with 403', async () => {
    for (const badOrigin of ['https://evil.example', 'https://artifacts.le-xot.dev', 'null']) {
      const response = await server().handle(
        new Request('http://localhost/api/users/u1/merge', {
          method: 'POST',
          headers: {
            origin: badOrigin,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ sourceUserId: 'u2' }),
        }),
      )

      expect(response.status).toBe(403)
      expect(response.headers.get('x-frame-options')).toBe('DENY')
      expect(await response.json()).toMatchObject({ statusCode: 403, error: 'Forbidden' })
    }
  })

  it('rejects mutating /api requests without Origin when Sec-Fetch-Site or Referer is untrusted', async () => {
    const crossSite = await server().handle(
      new Request('http://localhost/api/auth/logout', {
        method: 'POST',
        headers: { 'sec-fetch-site': 'cross-site' },
      }),
    )
    expect(crossSite.status).toBe(403)

    const badReferer = await server().handle(
      new Request('http://localhost/api/auth/logout', {
        method: 'POST',
        headers: { referer: 'https://evil.example/form' },
      }),
    )
    expect(badReferer.status).toBe(403)
  })

  it('rejects simple form content types on mutating /api routes with 415', async () => {
    for (const contentType of [
      'application/x-www-form-urlencoded',
      'text/plain; charset=utf-8',
      'multipart/form-data; boundary=abc',
    ]) {
      const response = await server().handle(
        new Request('http://localhost/api/users/u1/merge', {
          method: 'POST',
          headers: {
            origin: ALLOWED_ORIGIN,
            'content-type': contentType,
          },
          body: 'sourceUserId=u2',
        }),
      )

      expect(response.status).toBe(415)
      expect(await response.json()).toMatchObject({ statusCode: 415 })
    }
  })

  it('allows same-origin JSON mutations inside Telegram Mini App iframe (cross-site ancestor)', async () => {
    const response = await server().handle(
      new Request('http://localhost/api/auth/telegram/webapp', {
        method: 'POST',
        headers: {
          origin: ALLOWED_ORIGIN,
          'sec-fetch-site': 'cross-site',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ initData: 'bad' }),
      }),
    )

    // Доходит до хендлера (401 по подписи), не блокируется CSRF-гардом.
    expect(response.status).toBe(401)
  })

  it('allows multipart uploads on /api/auth/me/avatar from an allowed origin', async () => {
    const form = new FormData()
    const response = await server().handle(
      new Request('http://localhost/api/auth/me/avatar', {
        method: 'POST',
        headers: { origin: ALLOWED_ORIGIN },
        body: form,
      }),
    )

    // Доходит до auth-гарда (401), не режется 415.
    expect(response.status).toBe(401)
  })

  it('allows multipart uploads on /api/prints/:id/covers and /files only for POST from allowed origins', async () => {
    for (const path of ['/api/prints/print-123/covers', '/api/prints/print-123/files']) {
      const allowed = await server().handle(
        new Request(`http://localhost${path}`, {
          method: 'POST',
          headers: { origin: ALLOWED_ORIGIN },
          body: new FormData(),
        }),
      )
      expect(allowed.status).toBe(401)

      const crossOrigin = await server().handle(
        new Request(`http://localhost${path}`, {
          method: 'POST',
          headers: { origin: 'https://evil.example' },
          body: new FormData(),
        }),
      )
      expect(crossOrigin.status).toBe(403)

      const wrongMethod = await server().handle(
        new Request(`http://localhost${path}`, {
          method: 'PATCH',
          headers: { origin: ALLOWED_ORIGIN },
          body: new FormData(),
        }),
      )
      expect(wrongMethod.status).toBe(415)
    }

    const oversizedJson = await server().handle(
      new Request('http://localhost/api/prints', {
        method: 'POST',
        headers: {
          origin: ALLOWED_ORIGIN,
          'content-type': 'application/json',
          'content-length': String(9 * 1024 * 1024),
        },
        body: '{}',
      }),
    )
    expect(oversizedJson.status).toBe(413)
  })

  it('enforces per-route Content-Length caps (including webhooks, avatar, covers) and rejects chunked mutations without Content-Length', async () => {
    // Вебхуки из CSRF_EXEMPT_PATHS тоже ограничены 8 МиБ.
    for (const webhookPath of ['/api/telegram/webhook', '/api/twir/suggestion']) {
      const oversizedWebhook = await server().handle(
        new Request(`http://localhost${webhookPath}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'content-length': String(9 * 1024 * 1024),
          },
          body: '{}',
        }),
      )
      expect(oversizedWebhook.status).toBe(413)

      const chunkedWebhook = await server().handle(
        new Request(`http://localhost${webhookPath}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'transfer-encoding': 'chunked',
          },
          body: '{}',
        }),
      )
      expect(chunkedWebhook.status).toBe(411)
    }

    // Per-route лимиты для multipart-загрузок: 6 МиБ avatar, 16 МиБ cover, 52 МиБ build-файл.
    const oversizedAvatar = await server().handle(
      new Request('http://localhost/api/auth/me/avatar', {
        method: 'POST',
        headers: {
          origin: ALLOWED_ORIGIN,
          'content-type': 'multipart/form-data; boundary=abc',
          'content-length': String(7 * 1024 * 1024),
        },
        body: '',
      }),
    )
    expect(oversizedAvatar.status).toBe(413)

    const oversizedCover = await server().handle(
      new Request('http://localhost/api/prints/p1/covers', {
        method: 'POST',
        headers: {
          origin: ALLOWED_ORIGIN,
          'content-type': 'multipart/form-data; boundary=abc',
          'content-length': String(17 * 1024 * 1024),
        },
        body: '',
      }),
    )
    expect(oversizedCover.status).toBe(413)

    const oversizedFile = await server().handle(
      new Request('http://localhost/api/prints/p1/files', {
        method: 'POST',
        headers: {
          origin: ALLOWED_ORIGIN,
          'content-type': 'multipart/form-data; boundary=abc',
          'content-length': String(53 * 1024 * 1024),
        },
        body: '',
      }),
    )
    expect(oversizedFile.status).toBe(413)

    // 20 МиБ билд-файл проходит лимит размера и доходит до auth (401), не режется 413.
    const validSizedFile = await server().handle(
      new Request('http://localhost/api/prints/p1/files', {
        method: 'POST',
        headers: {
          origin: ALLOWED_ORIGIN,
          'content-type': 'multipart/form-data; boundary=abc',
          'content-length': String(20 * 1024 * 1024),
        },
        body: '',
      }),
    )
    expect(validSizedFile.status).toBe(401)

    const chunkedMutation = await server().handle(
      new Request('http://localhost/api/prints', {
        method: 'POST',
        headers: {
          origin: ALLOWED_ORIGIN,
          'content-type': 'application/json',
          'transfer-encoding': 'chunked',
        },
        body: '{}',
      }),
    )
    expect(chunkedMutation.status).toBe(411)
  })

  it('does not leak http_requests_in_flight when CSRF rejects a request', async () => {
    const metrics = createMetricsCollector({ wsConnections: () => 0 })
    const app = createHttpServer(createTestGateway(), {
      corsOrigins: CORS_ORIGINS,
      production: true,
      metrics,
    })

    const response = await app.handle(
      new Request('http://localhost/api/auth/logout', {
        method: 'POST',
        headers: { origin: 'https://evil.example' },
      }),
    )

    expect(response.status).toBe(403)
    const rendered = metrics.render()
    expect(rendered).toContain('gmd_http_requests_in_flight 0')
    expect(rendered).toContain('status_class="4xx"')
  })
})

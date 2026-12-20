import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFrontendHandler } from '../handler'
import {
  createFrontendMetricsCollector,
  createFrontendMetricsHandler,
  FRONTEND_METRICS_PATH,
  PROMETHEUS_CONTENT_TYPE,
} from '../metrics'

let root: string

beforeAll(() => {
  root = join(mkdtempSync(join(tmpdir(), 'gmd-frontend-metrics-')), 'dist')
  mkdirSync(join(root, 'assets'), { recursive: true })
  writeFileSync(
    join(root, 'index.html'),
    '<!doctype html><html><head><!--seo:start--><title>app</title><!--seo:end--></head><body>ok</body></html>',
  )
  writeFileSync(join(root, 'assets/app.js'), 'console.log(1)')
})

afterAll(() => {
  rmSync(join(root, '..'), { recursive: true, force: true })
})

describe('frontend server metrics', () => {
  it('tracks static, spa, sitemap, health, and 405 requests and exposes /metrics', async () => {
    const metrics = createFrontendMetricsCollector()
    const handleFrontend = createFrontendHandler({ root, production: true, metrics })
    const handleMetrics = createFrontendMetricsHandler(metrics)

    await handleFrontend(new Request('http://localhost/healthz'))
    await handleFrontend(new Request('http://localhost/sitemap.xml'))
    await handleFrontend(new Request('http://localhost/assets/app.js'))
    await handleFrontend(new Request('http://localhost/db/games'))
    await handleFrontend(new Request('http://localhost/db/games', { method: 'POST' }))

    const notFound = handleMetrics(new Request('http://localhost/other'))
    expect(notFound.status).toBe(404)

    const methodNotAllowed = handleMetrics(
      new Request(`http://localhost${FRONTEND_METRICS_PATH}`, { method: 'POST' }),
    )
    expect(methodNotAllowed.status).toBe(405)

    const res = handleMetrics(new Request(`http://localhost${FRONTEND_METRICS_PATH}`))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe(PROMETHEUS_CONTENT_TYPE)
    expect(res.headers.get('cache-control')).toBe('no-store')

    const body = await res.text()
    expect(body).toContain('gmd_frontend_http_requests_total{kind="health",status_class="2xx"} 1')
    expect(body).toContain('gmd_frontend_http_requests_total{kind="sitemap",status_class="2xx"} 1')
    expect(body).toContain('gmd_frontend_http_requests_total{kind="static",status_class="2xx"} 1')
    expect(body).toContain('gmd_frontend_http_requests_total{kind="spa",status_class="2xx"} 1')
    expect(body).toContain('gmd_frontend_http_requests_total{kind="other",status_class="4xx"} 1')
    expect(body).toContain('gmd_frontend_http_request_duration_seconds_count{kind="spa"} 1')
    expect(body).toMatch(/gmd_frontend_process_memory_bytes\{type="rss"\} \d+/)
    expect(body).toMatch(/gmd_frontend_process_uptime_seconds \d+/)
  })
})

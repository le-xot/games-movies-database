import { describe, expect, it } from 'bun:test'
import { WsEvents } from '@gmdb/contract'
import { createTestGateway } from '@backend/__tests__/helpers/gateway-stub'
import { bridgeWsEvents, createWsRegistry } from '@backend/gateway/ws'
import { createHttpServer } from '@backend/server/http'
import {
  createMetricsCollector,
  METRICS_PATH,
  normalizeRouteLabel,
  PROMETHEUS_CONTENT_TYPE,
} from '@backend/server/metrics'
import { DomainEvents } from '@backend/utils/domain-events'

describe('Prometheus metrics', () => {
  it('normalizes unknown and wildcard route labels to prevent cardinality explosion', () => {
    expect(normalizeRouteLabel(undefined)).toBe('unmatched')
    expect(normalizeRouteLabel('')).toBe('unmatched')
    expect(normalizeRouteLabel('*')).toBe('unmatched')
    expect(normalizeRouteLabel('/*')).toBe('unmatched')
    expect(normalizeRouteLabel('/api/records/:id')).toBe('/api/records/:id')
  })

  it('renders counters, cumulative histogram buckets, gauges, and process metrics', () => {
    let activeWs = 3
    const metrics = createMetricsCollector({ wsConnections: () => activeWs })

    metrics.onRequestStart()
    metrics.onRequestEnd({
      method: 'get',
      route: '/api/records',
      status: 200,
      durationSeconds: 0.02,
    })

    metrics.onRequestStart()
    metrics.onRequestEnd({
      method: 'POST',
      route: '/api/records',
      status: 429,
      durationSeconds: 0.15,
    })

    metrics.recordWsEvent(WsEvents.UPDATE_RECORDS)
    metrics.recordWsEvent(WsEvents.UPDATE_RECORDS)
    metrics.recordSchedulerRun({ job: 'weather', status: 'ok', durationSeconds: 0.25 })
    metrics.recordSchedulerRun({ job: 'weather', status: 'error', durationSeconds: 1.5 })
    metrics.recordRateLimitRedisError()

    const text = metrics.render()

    expect(text).toContain(
      'gmd_http_requests_total{method="GET",route="/api/records",status_class="2xx"} 1',
    )
    expect(text).toContain(
      'gmd_http_requests_total{method="POST",route="/api/records",status_class="4xx"} 1',
    )
    expect(text).toContain(
      'gmd_http_request_duration_seconds_bucket{method="GET",route="/api/records",le="0.01"} 0',
    )
    expect(text).toContain(
      'gmd_http_request_duration_seconds_bucket{method="GET",route="/api/records",le="0.025"} 1',
    )
    expect(text).toContain(
      'gmd_http_request_duration_seconds_bucket{method="GET",route="/api/records",le="+Inf"} 1',
    )
    expect(text).toContain(
      'gmd_http_request_duration_seconds_count{method="GET",route="/api/records"} 1',
    )
    expect(text).toContain('gmd_http_requests_in_flight 0')
    expect(text).toContain('gmd_rate_limit_rejected_total{method="POST",route="/api/records"} 1')
    expect(text).toContain('gmd_rate_limit_redis_errors_total 1')
    expect(text).toContain('gmd_scheduler_runs_total{job="weather",status="ok"} 1')
    expect(text).toContain('gmd_scheduler_runs_total{job="weather",status="error"} 1')
    expect(text).toContain('gmd_scheduler_duration_seconds_bucket{job="weather",le="0.5"} 1')
    expect(text).toContain('gmd_scheduler_duration_seconds_count{job="weather"} 2')
    expect(text).toContain('gmd_ws_connections 3')
    expect(text).toContain(`gmd_ws_events_published_total{event="${WsEvents.UPDATE_RECORDS}"} 2`)
    expect(text).toMatch(/gmd_process_memory_bytes\{type="rss"\} \d+/)
    expect(text).toMatch(/gmd_process_uptime_seconds \d+/)

    activeWs = 0
    expect(metrics.render()).toContain('gmd_ws_connections 0')
  })

  it('serves /metrics over HTTP and tracks API routes without counting /metrics itself', async () => {
    const wsRegistry = createWsRegistry()
    const metrics = createMetricsCollector({ wsConnections: () => wsRegistry.size() })
    const gateway = createTestGateway({
      rateLimit: {
        hit: async (key) => ({
          allowed: !key.includes('/health'),
          retryAfterSeconds: 30,
        }),
      },
    })
    const app = createHttpServer(gateway, {
      corsOrigins: ['https://le-xot.dev'],
      production: true,
      wsRegistry,
      metrics,
    })

    const readyRes = await app.handle(new Request('http://localhost/api/health/ready'))
    expect(readyRes.status).toBe(200)

    const authRes = await app.handle(new Request('http://localhost/api/auth/me'))
    expect(authRes.status).toBe(401)

    const paramRes = await app.handle(
      new Request('http://localhost/api/likes/999', { method: 'DELETE' }),
    )
    expect(paramRes.status).toBe(401)

    const limitedRes = await app.handle(new Request('http://localhost/api/health'))
    expect(limitedRes.status).toBe(429)

    const notFoundRes = await app.handle(new Request('http://localhost/api/missing-12345'))
    expect(notFoundRes.status).toBe(404)

    // Elysia планирует `onAfterResponse` на следующий тик, чтобы не задерживать ответ клиенту.
    await new Promise((resolve) => setTimeout(resolve, 10))

    const metricsRes = await app.handle(new Request(`http://localhost${METRICS_PATH}`))
    expect(metricsRes.status).toBe(200)
    expect(metricsRes.headers.get('content-type')).toBe(PROMETHEUS_CONTENT_TYPE)
    expect(metricsRes.headers.get('cache-control')).toBe('no-store')

    const body = await metricsRes.text()

    expect(body).toContain(
      'gmd_http_requests_total{method="GET",route="/api/health/ready",status_class="2xx"} 1',
    )
    expect(body).toContain(
      'gmd_http_requests_total{method="GET",route="/api/auth/me",status_class="4xx"} 1',
    )
    expect(body).toContain(
      'gmd_http_requests_total{method="DELETE",route="/api/likes/:recordId",status_class="4xx"} 1',
    )
    expect(body).not.toContain('/api/likes/999')
    expect(body).toContain(
      'gmd_http_requests_total{method="GET",route="/api/health",status_class="4xx"} 1',
    )
    expect(body).toContain('gmd_rate_limit_rejected_total{method="GET",route="/api/health"} 1')
    expect(body).toContain(
      'gmd_http_requests_total{method="GET",route="unmatched",status_class="4xx"} 1',
    )
    expect(body).not.toContain('missing-12345')
    expect(body).not.toContain(`route="${METRICS_PATH}"`)
    expect(body).toContain('gmd_http_requests_in_flight 0')
  })

  it('tracks published WS events via bridgeWsEvents', () => {
    const emitter = new DomainEvents()
    const metrics = createMetricsCollector()
    const published: string[] = []

    bridgeWsEvents({
      emitter,
      publisher: () => ({
        publish: (_topic, data) => published.push(data),
      }),
      onPublished: (event) => metrics.recordWsEvent(event),
    })

    emitter.emit(WsEvents.UPDATE_LIKES, { recordId: 1, userId: 'u1', action: 'created' })

    expect(published).toHaveLength(1)
    expect(metrics.render()).toContain(
      `gmd_ws_events_published_total{event="${WsEvents.UPDATE_LIKES}"} 1`,
    )
  })
})

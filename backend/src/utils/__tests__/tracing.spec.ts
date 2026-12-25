import { describe, expect, it, mock, spyOn } from 'bun:test'
import { createTestGateway } from '@backend/__tests__/helpers/gateway-stub'
import { createHttpServer } from '@backend/server/http'
import { Logger, configureLogger } from '@backend/utils/logger'
import { Scheduler } from '@backend/utils/scheduler'
import {
  formatTraceparent,
  getActiveTraceContext,
  parseTraceparent,
  Tracer,
} from '@backend/utils/tracing'

interface ExportedPayload {
  resourceSpans: Array<{
    resource: { attributes: Array<{ key: string; value: Record<string, unknown> }> }
    scopeSpans: Array<{
      spans: Array<{
        traceId: string
        spanId: string
        parentSpanId?: string
        name: string
        kind: number
        attributes: Array<{ key: string; value: Record<string, unknown> }>
        status: { code: number; message?: string }
      }>
    }>
  }>
}

function collectSpans(payloads: ExportedPayload[]) {
  return payloads.flatMap((p) => p.resourceSpans[0]?.scopeSpans[0]?.spans ?? [])
}

function parseJsonBody(body: RequestInit['body']): ExportedPayload {
  if (typeof body !== 'string') {
    throw new Error(`Expected string JSON request body, got ${typeof body}`)
  }
  return JSON.parse(body) as ExportedPayload
}

describe('tracing', () => {
  it('parses and formats valid W3C traceparent headers and rejects invalid ones', () => {
    const valid = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01'
    const parsed = parseTraceparent(valid)

    expect(parsed).toEqual({
      traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
      spanId: '00f067aa0ba902b7',
      sampled: true,
    })
    expect(formatTraceparent(parsed!)).toBe(valid)

    expect(parseTraceparent(null)).toBeNull()
    expect(parseTraceparent('invalid')).toBeNull()
    expect(parseTraceparent('00-00000000000000000000000000000000-00f067aa0ba902b7-01')).toBeNull()
    expect(parseTraceparent('00-4bf92f3577b34da6a3ce929d0e0e4736-0000000000000000-01')).toBeNull()
  })

  it('acts as a zero-overhead no-op for both runWithSpan and startSpan when endpoint is empty', async () => {
    const fetchImpl = mock(async () => new Response(null, { status: 200 }))
    const tracer = new Tracer({ endpoint: '', fetchImpl })

    expect(tracer.isEnabled()).toBe(false)

    const span = tracer.startSpan({ name: 'disabled' })
    expect(span.context.sampled).toBe(false)
    expect(span.context.traceId).toBe('0'.repeat(32))
    span.setAttribute('k', 'v')
    span.end()

    const result = await tracer.runWithSpan({ name: 'noop' }, () => {
      expect(getActiveTraceContext()).toBeUndefined()
      return 42
    })
    expect(result).toBe(42)

    await tracer.onModuleDestroy()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('exports nested OTLP/HTTP JSON spans and injects [trace_id=...] into Logger only inside spans', async () => {
    const requests: Array<{ url: string; payload: ExportedPayload }> = []
    const tracer = new Tracer({
      endpoint: 'http://victoria-traces.observability.svc:10428/insert/opentelemetry',
      serviceName: 'gmd-test',
      flushIntervalMs: 0,
      fetchImpl: async (url, init) => {
        requests.push({ url, payload: parseJsonBody(init.body) })
        return new Response(null, { status: 200 })
      },
    })

    configureLogger('info')
    const infoSpy = spyOn(console, 'info').mockImplementation(() => {})
    const log = new Logger('TraceTest')

    try {
      log.log('before-span')

      let activeTraceId = ''
      await tracer.runWithSpan({ name: 'parent', kind: 'SERVER' }, async () => {
        const parentCtx = getActiveTraceContext()
        expect(parentCtx).toBeDefined()
        activeTraceId = parentCtx!.traceId
        log.log('inside-span')

        await tracer.runWithSpan(
          { name: 'child', kind: 'CLIENT', attributes: { ok: true } },
          () => {
            const childCtx = getActiveTraceContext()
            expect(childCtx?.traceId).toBe(parentCtx?.traceId)
            expect(childCtx?.spanId).not.toBe(parentCtx?.spanId)
          },
        )
      })

      log.log('after-span')

      const lines = infoSpy.mock.calls.map((args) => args.map(String).join(' '))
      expect(lines[0]).not.toContain('[trace_id=')
      expect(lines[1]).toContain(`inside-span [trace_id=${activeTraceId}]`)
      expect(lines[2]).not.toContain('[trace_id=')
    } finally {
      infoSpy.mockRestore()
    }

    expect(getActiveTraceContext()).toBeUndefined()
    await tracer.onModuleDestroy()

    expect(requests).toHaveLength(1)
    expect(requests[0]?.url).toBe(
      'http://victoria-traces.observability.svc:10428/insert/opentelemetry/v1/traces',
    )
    const alloyUrls: string[] = []
    const alloyTracer = new Tracer({
      endpoint: 'http://alloy.observability.svc:4318',
      serviceName: 'gmd-backend',
      flushIntervalMs: 0,
      fetchImpl: async (url) => {
        alloyUrls.push(url)
        return new Response(null, { status: 200 })
      },
    })
    alloyTracer.startSpan({ name: 'alloy-check' }).end()
    await alloyTracer.onModuleDestroy()
    expect(alloyUrls).toEqual(['http://alloy.observability.svc:4318/v1/traces'])
    const resourceAttrs = requests[0]?.payload.resourceSpans[0]?.resource.attributes ?? []
    expect(resourceAttrs).toContainEqual({
      key: 'service.name',
      value: { stringValue: 'gmd-test' },
    })

    const spans = collectSpans(requests.map((r) => r.payload))
    expect(spans).toHaveLength(2)
    const [child, parent] = spans
    expect(child?.name).toBe('child')
    expect(child?.parentSpanId).toBe(parent?.spanId)
    expect(child?.traceId).toBe(parent?.traceId)
    expect(child?.status).toEqual({ code: 1 })
    expect(parent?.name).toBe('parent')
  })

  it('serializes flushes, enforces maxQueueSize under backpressure, and awaits in-flight batch on destroy', async () => {
    let activeFetches = 0
    let maxConcurrentFetches = 0
    const exportedNames: string[] = []
    let releaseFirstBatch!: () => void
    const firstBatchStarted = new Promise<void>((resolve) => {
      releaseFirstBatch = resolve
    })
    let unblockFirstBatch!: () => void
    const firstBatchGate = new Promise<void>((resolve) => {
      unblockFirstBatch = resolve
    })

    let callIndex = 0
    const tracer = new Tracer({
      endpoint: 'http://traces.local/v1/traces',
      maxBatchSize: 2,
      maxQueueSize: 3,
      flushIntervalMs: 0,
      fetchImpl: async (_url, init) => {
        const myCall = ++callIndex
        activeFetches += 1
        maxConcurrentFetches = Math.max(maxConcurrentFetches, activeFetches)
        const payload = parseJsonBody(init.body)

        if (myCall === 1) {
          releaseFirstBatch()
          await firstBatchGate
        }

        for (const span of collectSpans([payload])) {
          exportedNames.push(span.name)
        }
        activeFetches -= 1
        return new Response(null, { status: 200 })
      },
    })

    // First 2 spans trigger batch 1 (stalled in flight).
    tracer.startSpan({ name: 's1' }).end()
    tracer.startSpan({ name: 's2' }).end()
    await firstBatchStarted

    // While batch 1 is stalled, enqueue 5 more spans with maxQueueSize=3 -> s3 and s4 are evicted.
    for (const name of ['s3', 's4', 's5', 's6', 's7']) {
      tracer.startSpan({ name }).end()
    }

    // Start shutdown while batch 1 is still in flight; it must not resolve early.
    let destroyDone = false
    const destroyPromise = tracer.onModuleDestroy().then(() => {
      destroyDone = true
    })
    await Bun.sleep(10)
    expect(destroyDone).toBe(false)
    expect(maxConcurrentFetches).toBe(1)

    unblockFirstBatch()
    await destroyPromise

    expect(destroyDone).toBe(true)
    expect(maxConcurrentFetches).toBe(1)
    expect(exportedNames).toEqual(['s1', 's2', 's5', 's6', 's7'])
  })

  it('records error status when a traced span throws and wraps Scheduler jobs', async () => {
    const payloads: ExportedPayload[] = []
    const tracer = new Tracer({
      endpoint: 'http://traces.local/v1/traces',
      flushIntervalMs: 0,
      fetchImpl: async (_url, init) => {
        payloads.push(parseJsonBody(init.body))
        return new Response(null, { status: 200 })
      },
    })

    const completed: Array<{ job: string; status: 'ok' | 'error' }> = []
    const scheduler = new Scheduler({
      onJobEnd: (event) => completed.push({ job: event.job, status: event.status }),
      tracer,
    })
      .register({
        name: 'failing-job',
        everyMinutes: 1,
        run: () => {
          throw new Error('boom')
        },
      })
      .register({
        name: 'healthy-job',
        everyMinutes: 1,
        run: () => {
          expect(getActiveTraceContext()).toBeDefined()
        },
      })

    await scheduler.tick(new Date('2026-12-20T12:00:00Z'))
    await tracer.onModuleDestroy()

    expect(completed).toEqual([
      { job: 'failing-job', status: 'error' },
      { job: 'healthy-job', status: 'ok' },
    ])

    const spans = collectSpans(payloads)
    const failing = spans.find((s) => s.name === 'scheduler.failing-job')
    const healthy = spans.find((s) => s.name === 'scheduler.healthy-job')
    expect(failing?.status).toEqual({ code: 2, message: 'boom' })
    expect(healthy?.status).toEqual({ code: 1 })
  })

  it('isolates trace context across in-process app.handle() calls and untracked endpoints', async () => {
    const payloads: ExportedPayload[] = []
    const tracer = new Tracer({
      endpoint: 'http://traces.local/v1/traces',
      flushIntervalMs: 0,
      fetchImpl: async (_url, init) => {
        payloads.push(parseJsonBody(init.body))
        return new Response(null, { status: 200 })
      },
    })

    const app = createHttpServer(createTestGateway(), {
      corsOrigins: ['https://le-xot.dev'],
      tracer,
    })

    const incomingTraceId = '4bf92f3577b34da6a3ce929d0e0e4736'
    const incomingParentId = '00f067aa0ba902b7'

    const res = await app.handle(
      new Request('http://localhost/api/health/live', {
        headers: { traceparent: `00-${incomingTraceId}-${incomingParentId}-01` },
      }),
    )
    expect(res.status).toBe(200)
    const echoed = parseTraceparent(res.headers.get('traceparent'))
    expect(echoed?.traceId).toBe(incomingTraceId)
    expect(echoed?.spanId).not.toBe(incomingParentId)
    expect(getActiveTraceContext()).toBeUndefined()

    const metricsRes = await app.handle(new Request('http://localhost/metrics'))
    expect(metricsRes.status).toBe(200)
    expect(metricsRes.headers.get('traceparent')).toBeNull()
    expect(getActiveTraceContext()).toBeUndefined()

    await new Promise((resolve) => setTimeout(resolve, 10))
    await tracer.onModuleDestroy()

    const spans = collectSpans(payloads)
    expect(spans).toHaveLength(1)
    expect(spans[0]?.name).toBe('GET /api/health/live')
    expect(spans[0]?.traceId).toBe(incomingTraceId)
    expect(spans[0]?.parentSpanId).toBe(incomingParentId)
    expect(spans[0]?.attributes).toContainEqual({
      key: 'http.response.status_code',
      value: { intValue: '200' },
    })
  })
})

import { AsyncLocalStorage } from 'node:async_hooks'
import { randomBytes } from 'node:crypto'

export type SpanKind = 'INTERNAL' | 'SERVER' | 'CLIENT'

export type SpanAttributeValue = string | number | boolean

export interface TraceContext {
  readonly traceId: string
  readonly spanId: string
  readonly sampled: boolean
}

export interface StartSpanOptions {
  name: string
  kind?: SpanKind
  parent?: TraceContext | null
  attributes?: Record<string, SpanAttributeValue | undefined>
}

export interface EndSpanOptions {
  name?: string
  attributes?: Record<string, SpanAttributeValue | undefined>
  error?: unknown
  errorMessage?: string
}

export interface ActiveSpan {
  readonly context: TraceContext
  setAttribute(key: string, value: SpanAttributeValue | undefined): void
  end(options?: EndSpanOptions): void
}

export interface TracerOptions {
  /** Base OTLP HTTP endpoint (e.g. `http://victoria-traces.observability.svc:10428/insert/opentelemetry`). */
  endpoint: string | null | undefined
  serviceName?: string
  maxBatchSize?: number
  flushIntervalMs?: number
  maxQueueSize?: number
  fetchImpl?: (input: string, init: RequestInit) => Promise<Response>
  onExportError?: (error: unknown) => void
}

interface OtlpAttribute {
  key: string
  value:
    | { stringValue: string }
    | { intValue: string }
    | { doubleValue: number }
    | { boolValue: boolean }
}

interface OtlpSpan {
  traceId: string
  spanId: string
  parentSpanId?: string
  name: string
  kind: number
  startTimeUnixNano: string
  endTimeUnixNano: string
  attributes: OtlpAttribute[]
  status: { code: number; message?: string }
}

const SPAN_KIND_CODE: Record<SpanKind, number> = {
  INTERNAL: 1,
  SERVER: 2,
  CLIENT: 3,
}

const STATUS_OK = 1
const STATUS_ERROR = 2

const TRACEPARENT_RE = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/
const ZERO_TRACE_ID = '0'.repeat(32)
const ZERO_SPAN_ID = '0'.repeat(16)

const NOOP_SPAN: ActiveSpan = Object.freeze({
  context: Object.freeze({
    traceId: ZERO_TRACE_ID,
    spanId: ZERO_SPAN_ID,
    sampled: false,
  }),
  setAttribute() {},
  end() {},
})

const DEFAULT_SERVICE_NAME = 'gmd-backend'
const DEFAULT_MAX_BATCH_SIZE = 64
const DEFAULT_FLUSH_INTERVAL_MS = 5_000
const DEFAULT_MAX_QUEUE_SIZE = 1_024
const EXPORT_TIMEOUT_MS = 3_000
const ERROR_THROTTLE_MS = 60_000

const traceStorage = new AsyncLocalStorage<TraceContext | undefined>()

export function getActiveTraceContext(): TraceContext | undefined {
  return traceStorage.getStore()
}

export function runWithTraceContext<T>(context: TraceContext | undefined, fn: () => T): T {
  return traceStorage.run(context, fn)
}

export function parseTraceparent(header: string | null | undefined): TraceContext | null {
  if (!header) return null
  const match = TRACEPARENT_RE.exec(header.trim().toLowerCase())
  if (!match) return null

  const traceId = match[1]!
  const spanId = match[2]!
  const flags = Number.parseInt(match[3]!, 16)
  if (traceId === ZERO_TRACE_ID || spanId === ZERO_SPAN_ID) return null

  return {
    traceId,
    spanId,
    sampled: (flags & 1) === 1,
  }
}

export function formatTraceparent(context: TraceContext): string {
  return `00-${context.traceId}-${context.spanId}-${context.sampled ? '01' : '00'}`
}

function randomHex(bytes: number): string {
  return randomBytes(bytes).toString('hex')
}

function normalizeTracesUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (trimmed.endsWith('/v1/traces')) return trimmed
  return `${trimmed}/v1/traces`
}

function toOtlpAttributes(attrs: Record<string, SpanAttributeValue | undefined>): OtlpAttribute[] {
  const result: OtlpAttribute[] = []
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined) continue
    if (typeof value === 'string') {
      result.push({ key, value: { stringValue: value } })
    } else if (typeof value === 'boolean') {
      result.push({ key, value: { boolValue: value } })
    } else if (Number.isInteger(value)) {
      result.push({ key, value: { intValue: String(value) } })
    } else if (Number.isFinite(value)) {
      result.push({ key, value: { doubleValue: value } })
    }
  }
  return result
}

function errorMessageOf(error: unknown): string {
  if (error instanceof Error) return error.message || error.name
  return String(error)
}

/**
 * Lightweight zero-dependency OpenTelemetry tracer (W3C traceparent + OTLP/HTTP JSON).
 * Disabled with zero overhead when `endpoint` is empty.
 */
export class Tracer {
  private readonly tracesUrl: string | null
  private readonly serviceName: string
  private readonly maxBatchSize: number
  private readonly flushIntervalMs: number
  private readonly maxQueueSize: number
  private readonly fetchImpl: (input: string, init: RequestInit) => Promise<Response>
  private readonly onExportError?: ((error: unknown) => void) | undefined

  private readonly queue: OtlpSpan[] = []
  private inFlightFlush: Promise<void> | null = null
  private destroyed = false
  private timer: ReturnType<typeof setInterval> | null = null
  private lastErrorReportAt = 0

  constructor(options: TracerOptions) {
    const rawEndpoint = options.endpoint?.trim()
    this.tracesUrl = rawEndpoint ? normalizeTracesUrl(rawEndpoint) : null
    this.serviceName = options.serviceName?.trim() || DEFAULT_SERVICE_NAME
    this.maxBatchSize = options.maxBatchSize ?? DEFAULT_MAX_BATCH_SIZE
    this.flushIntervalMs = options.flushIntervalMs ?? DEFAULT_FLUSH_INTERVAL_MS
    this.maxQueueSize = options.maxQueueSize ?? DEFAULT_MAX_QUEUE_SIZE
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init))
    this.onExportError = options.onExportError

    if (this.tracesUrl && this.flushIntervalMs > 0) {
      this.timer = setInterval(() => {
        void this.flush()
      }, this.flushIntervalMs)
      this.timer.unref?.()
    }
  }

  isEnabled(): boolean {
    return this.tracesUrl !== null
  }

  startSpan(options: StartSpanOptions): ActiveSpan {
    if (!this.tracesUrl) return NOOP_SPAN

    const parent = options.parent === undefined ? getActiveTraceContext() : options.parent
    const context: TraceContext = {
      traceId: parent?.traceId ?? randomHex(16),
      spanId: randomHex(8),
      sampled: parent ? parent.sampled : true,
    }

    const startWallNs = BigInt(Date.now()) * 1_000_000n
    const startMonoNs = Bun.nanoseconds()
    const attrs: Record<string, SpanAttributeValue | undefined> = { ...options.attributes }
    let spanName = options.name
    let ended = false

    return {
      context,
      setAttribute(key, value) {
        attrs[key] = value
      },
      end: (endOptions = {}) => {
        if (ended) return
        ended = true
        if (!context.sampled) return

        if (endOptions.name) spanName = endOptions.name
        if (endOptions.attributes) {
          Object.assign(attrs, endOptions.attributes)
        }

        const elapsedNs = BigInt(Math.max(0, Math.round(Bun.nanoseconds() - startMonoNs)))
        const endWallNs = startWallNs + elapsedNs

        const hasError = endOptions.error !== undefined || endOptions.errorMessage !== undefined
        const status = hasError
          ? {
              code: STATUS_ERROR,
              message: endOptions.errorMessage ?? errorMessageOf(endOptions.error),
            }
          : { code: STATUS_OK }

        this.enqueue({
          traceId: context.traceId,
          spanId: context.spanId,
          ...(parent?.spanId ? { parentSpanId: parent.spanId } : {}),
          name: spanName,
          kind: SPAN_KIND_CODE[options.kind ?? 'INTERNAL'],
          startTimeUnixNano: startWallNs.toString(),
          endTimeUnixNano: endWallNs.toString(),
          attributes: toOtlpAttributes(attrs),
          status,
        })
      },
    }
  }

  async runWithSpan<T>(
    options: StartSpanOptions,
    fn: (span: ActiveSpan | undefined) => Promise<T> | T,
  ): Promise<T> {
    if (!this.isEnabled()) {
      return await fn(undefined)
    }

    const span = this.startSpan(options)
    try {
      const result = await traceStorage.run(span.context, () => fn(span))
      span.end()
      return result
    } catch (error) {
      span.end({ error })
      throw error
    }
  }

  async flush(): Promise<void> {
    if (!this.tracesUrl) return

    while (this.inFlightFlush) {
      await this.inFlightFlush
    }
    if (this.queue.length === 0) return

    const batch = this.queue.splice(0, this.maxBatchSize)
    const run = this.sendBatch(this.tracesUrl, batch).finally(() => {
      if (this.inFlightFlush === run) {
        this.inFlightFlush = null
      }
      if (!this.destroyed && this.queue.length >= this.maxBatchSize) {
        void this.flush()
      }
    })
    this.inFlightFlush = run
    await run
  }

  async onModuleDestroy(): Promise<void> {
    this.destroyed = true
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    while (this.inFlightFlush || this.queue.length > 0) {
      await this.flush()
    }
  }

  private async sendBatch(url: string, batch: OtlpSpan[]): Promise<void> {
    const payload = {
      resourceSpans: [
        {
          resource: {
            attributes: toOtlpAttributes({ 'service.name': this.serviceName }),
          },
          scopeSpans: [
            {
              scope: { name: 'gmd' },
              spans: batch,
            },
          ],
        },
      ],
    }

    try {
      const response = await this.fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(EXPORT_TIMEOUT_MS),
      })
      if (!response.ok) {
        this.reportExportError(new Error(`OTLP export returned HTTP ${response.status}`))
      }
    } catch (error) {
      this.reportExportError(error)
    }
  }

  private enqueue(span: OtlpSpan): void {
    if (this.queue.length >= this.maxQueueSize) {
      this.queue.shift()
    }
    this.queue.push(span)
    if (this.queue.length >= this.maxBatchSize && !this.inFlightFlush) {
      void this.flush()
    }
  }

  private reportExportError(error: unknown): void {
    if (!this.onExportError) return
    const now = Date.now()
    if (now - this.lastErrorReportAt < ERROR_THROTTLE_MS) return
    this.lastErrorReportAt = now
    this.onExportError(error)
  }
}

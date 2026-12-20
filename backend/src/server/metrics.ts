import process from 'node:process'

export const METRICS_PATH = '/metrics'
export const PROMETHEUS_CONTENT_TYPE = 'text/plain; version=0.0.4; charset=utf-8'

const HTTP_DURATION_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5] as const
const SCHEDULER_DURATION_BUCKETS = [0.01, 0.05, 0.1, 0.5, 1, 5, 15, 60] as const

interface HistogramState {
  counts: number[]
  sum: number
  count: number
}

export interface MetricsOptions {
  /** Текущее число активных WebSocket-подключений (из `WsRegistry`). */
  wsConnections?: () => number
}

export interface MetricsCollector {
  onRequestStart(): void
  onRequestEnd(params: {
    method: string
    route: string
    status: number
    durationSeconds: number
  }): void
  recordWsEvent(event: string): void
  recordSchedulerRun(params: { job: string; status: 'ok' | 'error'; durationSeconds: number }): void
  recordRateLimitRedisError(): void
  render(): string
}

function escapeLabelValue(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('\n', '\\n').replaceAll('"', '\\"')
}

function formatLabels(labels: Record<string, string>): string {
  const entries = Object.entries(labels)
  if (entries.length === 0) return ''

  const body = entries.map(([key, value]) => `${key}="${escapeLabelValue(value)}"`).join(',')
  return `{${body}}`
}

function statusClass(status: number): string {
  if (status >= 200 && status < 300) return '2xx'
  if (status >= 300 && status < 400) return '3xx'
  if (status >= 400 && status < 500) return '4xx'
  if (status >= 500 && status < 600) return '5xx'
  return 'other'
}

/**
 * Нормализует шаблон маршрута для Prometheus-лейбла: ограничиваем кардинальность,
 * чтобы произвольные 404-пути не плодили бесконечные временные ряды.
 */
export function normalizeRouteLabel(route: string | undefined): string {
  if (!route) return 'unmatched'

  const trimmed = route.trim()
  if (!trimmed || trimmed === '*' || trimmed === '/*') return 'unmatched'

  return trimmed
}

/**
 * Минимальный реестр Prometheus-метрик без внешних зависимостей.
 * Отдаётся по внутреннему `GET /metrics` (вне `/api`, не публикуется через Traefik).
 */
export function createMetricsCollector(options: MetricsOptions = {}): MetricsCollector {
  let inFlight = 0
  const httpRequests = new Map<string, { labels: Record<string, string>; value: number }>()
  const httpDurations = new Map<string, { labels: Record<string, string>; state: HistogramState }>()
  const rateLimitRejected = new Map<string, { labels: Record<string, string>; value: number }>()
  let rateLimitRedisErrors = 0
  const wsEvents = new Map<string, { labels: Record<string, string>; value: number }>()
  const schedulerRuns = new Map<string, { labels: Record<string, string>; value: number }>()
  const schedulerDurations = new Map<
    string,
    { labels: Record<string, string>; state: HistogramState }
  >()

  function incrementCounter(
    store: Map<string, { labels: Record<string, string>; value: number }>,
    labels: Record<string, string>,
  ): void {
    const key = formatLabels(labels)
    const entry = store.get(key)
    if (entry) {
      entry.value += 1
      return
    }
    store.set(key, { labels, value: 1 })
  }

  function observeHistogram(
    store: Map<string, { labels: Record<string, string>; state: HistogramState }>,
    buckets: readonly number[],
    labels: Record<string, string>,
    durationSeconds: number,
  ): void {
    const safeDuration =
      Number.isFinite(durationSeconds) && durationSeconds >= 0 ? durationSeconds : 0
    const key = formatLabels(labels)
    let entry = store.get(key)

    if (!entry) {
      entry = {
        labels,
        state: {
          counts: new Array<number>(buckets.length).fill(0),
          sum: 0,
          count: 0,
        },
      }
      store.set(key, entry)
    }

    for (let i = 0; i < buckets.length; i += 1) {
      if (safeDuration <= buckets[i]!) {
        entry.state.counts[i] = (entry.state.counts[i] ?? 0) + 1
      }
    }
    entry.state.sum += safeDuration
    entry.state.count += 1
  }

  return {
    onRequestStart() {
      inFlight += 1
    },

    onRequestEnd({ method, route, status, durationSeconds }) {
      inFlight = Math.max(0, inFlight - 1)

      const upper = method.toUpperCase()
      const normalizedMethod =
        upper === 'GET' ||
        upper === 'POST' ||
        upper === 'PUT' ||
        upper === 'PATCH' ||
        upper === 'DELETE' ||
        upper === 'HEAD' ||
        upper === 'OPTIONS'
          ? upper
          : 'OTHER'
      const normalizedRoute = normalizeRouteLabel(route)

      incrementCounter(httpRequests, {
        method: normalizedMethod,
        route: normalizedRoute,
        status_class: statusClass(status),
      })

      observeHistogram(
        httpDurations,
        HTTP_DURATION_BUCKETS,
        { method: normalizedMethod, route: normalizedRoute },
        durationSeconds,
      )

      if (status === 429) {
        incrementCounter(rateLimitRejected, {
          method: normalizedMethod,
          route: normalizedRoute,
        })
      }
    },

    recordWsEvent(event) {
      incrementCounter(wsEvents, { event })
    },

    recordSchedulerRun({ job, status, durationSeconds }) {
      incrementCounter(schedulerRuns, { job, status })
      observeHistogram(schedulerDurations, SCHEDULER_DURATION_BUCKETS, { job }, durationSeconds)
    },

    recordRateLimitRedisError() {
      rateLimitRedisErrors += 1
    },

    render() {
      const lines: string[] = []

      lines.push('# HELP gmd_http_requests_total Total HTTP requests handled by backend')
      lines.push('# TYPE gmd_http_requests_total counter')
      for (const { labels, value } of httpRequests.values()) {
        lines.push(`gmd_http_requests_total${formatLabels(labels)} ${value}`)
      }

      lines.push('# HELP gmd_http_request_duration_seconds HTTP request duration in seconds')
      lines.push('# TYPE gmd_http_request_duration_seconds histogram')
      for (const { labels, state } of httpDurations.values()) {
        for (let i = 0; i < HTTP_DURATION_BUCKETS.length; i += 1) {
          const le = String(HTTP_DURATION_BUCKETS[i])
          lines.push(
            `gmd_http_request_duration_seconds_bucket${formatLabels({ ...labels, le })} ${state.counts[i]}`,
          )
        }
        lines.push(
          `gmd_http_request_duration_seconds_bucket${formatLabels({ ...labels, le: '+Inf' })} ${state.count}`,
        )
        lines.push(`gmd_http_request_duration_seconds_sum${formatLabels(labels)} ${state.sum}`)
        lines.push(`gmd_http_request_duration_seconds_count${formatLabels(labels)} ${state.count}`)
      }

      lines.push('# HELP gmd_http_requests_in_flight Currently active HTTP requests')
      lines.push('# TYPE gmd_http_requests_in_flight gauge')
      lines.push(`gmd_http_requests_in_flight ${inFlight}`)

      lines.push('# HELP gmd_rate_limit_rejected_total HTTP requests rejected with 429')
      lines.push('# TYPE gmd_rate_limit_rejected_total counter')
      for (const { labels, value } of rateLimitRejected.values()) {
        lines.push(`gmd_rate_limit_rejected_total${formatLabels(labels)} ${value}`)
      }

      lines.push(
        '# HELP gmd_rate_limit_redis_errors_total Rate-limiter Redis errors (fail-open skips)',
      )
      lines.push('# TYPE gmd_rate_limit_redis_errors_total counter')
      lines.push(`gmd_rate_limit_redis_errors_total ${rateLimitRedisErrors}`)

      lines.push('# HELP gmd_scheduler_runs_total Background scheduler job executions')
      lines.push('# TYPE gmd_scheduler_runs_total counter')
      for (const { labels, value } of schedulerRuns.values()) {
        lines.push(`gmd_scheduler_runs_total${formatLabels(labels)} ${value}`)
      }

      lines.push(
        '# HELP gmd_scheduler_duration_seconds Background scheduler job duration in seconds',
      )
      lines.push('# TYPE gmd_scheduler_duration_seconds histogram')
      for (const { labels, state } of schedulerDurations.values()) {
        for (let i = 0; i < SCHEDULER_DURATION_BUCKETS.length; i += 1) {
          const le = String(SCHEDULER_DURATION_BUCKETS[i])
          lines.push(
            `gmd_scheduler_duration_seconds_bucket${formatLabels({ ...labels, le })} ${state.counts[i]}`,
          )
        }
        lines.push(
          `gmd_scheduler_duration_seconds_bucket${formatLabels({ ...labels, le: '+Inf' })} ${state.count}`,
        )
        lines.push(`gmd_scheduler_duration_seconds_sum${formatLabels(labels)} ${state.sum}`)
        lines.push(`gmd_scheduler_duration_seconds_count${formatLabels(labels)} ${state.count}`)
      }

      lines.push('# HELP gmd_ws_connections Active WebSocket connections')
      lines.push('# TYPE gmd_ws_connections gauge')
      lines.push(`gmd_ws_connections ${options.wsConnections?.() ?? 0}`)

      lines.push('# HELP gmd_ws_events_published_total WebSocket domain events broadcast')
      lines.push('# TYPE gmd_ws_events_published_total counter')
      for (const { labels, value } of wsEvents.values()) {
        lines.push(`gmd_ws_events_published_total${formatLabels(labels)} ${value}`)
      }

      const mem = process.memoryUsage()
      lines.push('# HELP gmd_process_memory_bytes Process memory usage in bytes')
      lines.push('# TYPE gmd_process_memory_bytes gauge')
      lines.push(`gmd_process_memory_bytes{type="rss"} ${mem.rss}`)
      lines.push(`gmd_process_memory_bytes{type="heap_used"} ${mem.heapUsed}`)
      lines.push(`gmd_process_memory_bytes{type="heap_total"} ${mem.heapTotal}`)
      lines.push(`gmd_process_memory_bytes{type="external"} ${mem.external}`)

      lines.push('# HELP gmd_process_uptime_seconds Process uptime in seconds')
      lines.push('# TYPE gmd_process_uptime_seconds gauge')
      lines.push(`gmd_process_uptime_seconds ${Math.floor(process.uptime())}`)

      return `${lines.join('\n')}\n`
    },
  }
}

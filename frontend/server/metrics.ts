import process from 'node:process'

export const FRONTEND_METRICS_PATH = '/metrics'
export const PROMETHEUS_CONTENT_TYPE = 'text/plain; version=0.0.4; charset=utf-8'

export type FrontendRequestKind = 'static' | 'spa' | 'sitemap' | 'health' | 'other'

const DURATION_BUCKETS = [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1] as const

interface HistogramState {
  counts: number[]
  sum: number
  count: number
}

export interface FrontendMetricsCollector {
  recordRequest(params: {
    kind: FrontendRequestKind
    status: number
    durationSeconds: number
  }): void
  render(): string
}

function statusClass(status: number): string {
  if (status >= 200 && status < 300) return '2xx'
  if (status >= 300 && status < 400) return '3xx'
  if (status >= 400 && status < 500) return '4xx'
  if (status >= 500 && status < 600) return '5xx'
  return 'other'
}

function formatLabels(labels: Record<string, string>): string {
  const body = Object.entries(labels)
    .map(([key, value]) => `${key}="${value}"`)
    .join(',')
  return `{${body}}`
}

/**
 * Minimal zero-dependency Prometheus metrics registry for `frontend/server`.
 * Served on a dedicated internal metrics port (never exposed via Traefik).
 */
export function createFrontendMetricsCollector(): FrontendMetricsCollector {
  const requests = new Map<string, { labels: Record<string, string>; value: number }>()
  const durations = new Map<string, { labels: Record<string, string>; state: HistogramState }>()

  return {
    recordRequest({ kind, status, durationSeconds }) {
      const reqLabels = { kind, status_class: statusClass(status) }
      const reqKey = formatLabels(reqLabels)
      const existingReq = requests.get(reqKey)
      if (existingReq) {
        existingReq.value += 1
      } else {
        requests.set(reqKey, { labels: reqLabels, value: 1 })
      }

      const safeDuration =
        Number.isFinite(durationSeconds) && durationSeconds >= 0 ? durationSeconds : 0
      const durLabels = { kind }
      const durKey = formatLabels(durLabels)
      let durEntry = durations.get(durKey)
      if (!durEntry) {
        durEntry = {
          labels: durLabels,
          state: {
            counts: new Array<number>(DURATION_BUCKETS.length).fill(0),
            sum: 0,
            count: 0,
          },
        }
        durations.set(durKey, durEntry)
      }
      for (let i = 0; i < DURATION_BUCKETS.length; i += 1) {
        if (safeDuration <= DURATION_BUCKETS[i]) {
          durEntry.state.counts[i] = (durEntry.state.counts[i] ?? 0) + 1
        }
      }
      durEntry.state.sum += safeDuration
      durEntry.state.count += 1
    },

    render() {
      const lines: string[] = []

      lines.push('# HELP gmd_frontend_http_requests_total Total HTTP requests handled by frontend')
      lines.push('# TYPE gmd_frontend_http_requests_total counter')
      for (const { labels, value } of requests.values()) {
        lines.push(`gmd_frontend_http_requests_total${formatLabels(labels)} ${value}`)
      }

      lines.push(
        '# HELP gmd_frontend_http_request_duration_seconds Frontend HTTP request duration in seconds',
      )
      lines.push('# TYPE gmd_frontend_http_request_duration_seconds histogram')
      for (const { labels, state } of durations.values()) {
        for (let i = 0; i < DURATION_BUCKETS.length; i += 1) {
          const le = String(DURATION_BUCKETS[i])
          lines.push(
            `gmd_frontend_http_request_duration_seconds_bucket${formatLabels({ ...labels, le })} ${state.counts[i]}`,
          )
        }
        lines.push(
          `gmd_frontend_http_request_duration_seconds_bucket${formatLabels({ ...labels, le: '+Inf' })} ${state.count}`,
        )
        lines.push(
          `gmd_frontend_http_request_duration_seconds_sum${formatLabels(labels)} ${state.sum}`,
        )
        lines.push(
          `gmd_frontend_http_request_duration_seconds_count${formatLabels(labels)} ${state.count}`,
        )
      }

      const mem = process.memoryUsage()
      lines.push('# HELP gmd_frontend_process_memory_bytes Frontend process memory usage in bytes')
      lines.push('# TYPE gmd_frontend_process_memory_bytes gauge')
      lines.push(`gmd_frontend_process_memory_bytes{type="rss"} ${mem.rss}`)
      lines.push(`gmd_frontend_process_memory_bytes{type="heap_used"} ${mem.heapUsed}`)
      lines.push(`gmd_frontend_process_memory_bytes{type="heap_total"} ${mem.heapTotal}`)

      lines.push('# HELP gmd_frontend_process_uptime_seconds Frontend process uptime in seconds')
      lines.push('# TYPE gmd_frontend_process_uptime_seconds gauge')
      lines.push(`gmd_frontend_process_uptime_seconds ${Math.floor(process.uptime())}`)

      return `${lines.join('\n')}\n`
    },
  }
}

export function createFrontendMetricsHandler(metrics: FrontendMetricsCollector) {
  return function handleMetrics(request: Request): Response {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, HEAD' } })
    }
    const { pathname } = new URL(request.url)
    if (pathname !== FRONTEND_METRICS_PATH) {
      return new Response('Not Found', { status: 404 })
    }
    return new Response(request.method === 'HEAD' ? null : metrics.render(), {
      status: 200,
      headers: {
        'content-type': PROMETHEUS_CONTENT_TYPE,
        'cache-control': 'no-store',
      },
    })
  }
}

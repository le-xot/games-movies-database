import process from 'node:process'
import { createGateway } from '@backend/gateway'
import { bridgeWsEvents, createWsRegistry } from '@backend/gateway/ws'
import { createContainer } from '@backend/server/container'
import { createHttpServer } from '@backend/server/http'
import { createMetricsCollector } from '@backend/server/metrics'
import { createShutdownHandler } from '@backend/server/shutdown'
import { parseCorsOrigins } from '@backend/utils/cors-origins'
import { env } from '@backend/utils/enviroments'
import { Logger, configureLogger } from '@backend/utils/logger'
import { Tracer } from '@backend/utils/tracing'

/**
 * Продовая точка входа бэкенда: HTTP-обвязка вокруг Elysia-гейтвея (`/api`) и
 * мост доменных событий в нативный WebSocket (`/ws`).
 *
 * Запуск: `bun run start` (порт `APP_PORT`).
 */

/** Больше 8 МиБ не принимаем: аватар ограничен 5 МиБ, остальные тела мелкие. */
const MAX_REQUEST_BODY_BYTES = 8 * 1024 * 1024

configureLogger(env.LOG_LEVEL)

const production = env.NODE_ENV === 'production'
const wsRegistry = createWsRegistry()
const metrics = createMetricsCollector({ wsConnections: () => wsRegistry.size() })
const tracer = new Tracer({
  endpoint: env.OTEL_EXPORTER_OTLP_ENDPOINT,
  serviceName: env.OTEL_SERVICE_NAME,
  onExportError: (error) => new Logger('Tracing').warn(`OTLP export failed: ${String(error)}`),
})
const container = createContainer({ metrics, tracer })

const app = createHttpServer(createGateway(container.deps), {
  corsOrigins: parseCorsOrigins(env.CORS_ORIGINS),
  production,
  wsRegistry,
  metrics,
  tracer,
})

const port = env.APP_PORT

await container.init()

const logger = new Logger('Server')

if (production && env.JWT_SECRET.length < 32) {
  logger.warn(
    'JWT_SECRET is shorter than 32 characters; rotate via JWT_SECRET + JWT_SECRET_PREVIOUS',
  )
}

app.listen({ port, hostname: '0.0.0.0', maxRequestBodySize: MAX_REQUEST_BODY_BYTES }, () => {
  bridgeWsEvents({
    emitter: container.emitter,
    publisher: () => app.server ?? undefined,
    onPublished: (event) => metrics.recordWsEvent(event),
  })

  logger.log(`🚀 Gateway listening on http://localhost:${port}/api (WS: ws://localhost:${port}/ws)`)
})

const shutdown = createShutdownHandler({
  markDraining: () => container.markDraining(),
  closeSockets: () => wsRegistry.closeAll(1001, 'Server shutting down'),
  stopServer: () => app.stop(),
  closeContainer: () => container.close(),
  exit: (code) => process.exit(code),
  // В dev не тормозим Ctrl+C пятисекундным drain'ом для Traefik.
  drainDelayMs: production ? 5_000 : 0,
})

process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))

import { resolve } from 'node:path'
import process from 'node:process'
import { createGateway } from '@backend/gateway'
import { bridgeWsEvents, createWsRegistry } from '@backend/gateway/ws'
import { createContainer } from '@backend/server/container'
import { createHttpServer } from '@backend/server/http'
import { createShutdownHandler } from '@backend/server/shutdown'
import { parseCorsOrigins } from '@backend/utils/cors-origins'
import { env } from '@backend/utils/enviroments'
import { Logger, configureLogger } from '@backend/utils/logger'

/**
 * Продовая точка входа: HTTP-обвязка вокруг Elysia-гейтвея, раздача собранного
 * фронта и мост доменных событий в нативный WebSocket.
 *
 * Запуск: `bun run start` (порт `APP_PORT`).
 */

/** Больше 8 МиБ не принимаем: аватар ограничен 5 МиБ, остальные тела мелкие. */
const MAX_REQUEST_BODY_BYTES = 8 * 1024 * 1024

configureLogger(env.LOG_LEVEL)

const production = env.NODE_ENV === 'production'
const container = createContainer()
const wsRegistry = createWsRegistry()

const app = createHttpServer(createGateway(container.deps), {
  corsOrigins: parseCorsOrigins(env.CORS_ORIGINS),
  production,
  staticRoot: resolve(import.meta.dir, '../../frontend/dist'),
  siteUrl: env.APP_PUBLIC_URL,
  wsRegistry,
})

const port = env.APP_PORT

await container.init()

const logger = new Logger('Server')

app.listen({ port, hostname: '0.0.0.0', maxRequestBodySize: MAX_REQUEST_BODY_BYTES }, () => {
  bridgeWsEvents({
    emitter: container.emitter,
    publisher: () => app.server ?? undefined,
  })

  logger.log(`Gateway слушает http://localhost:${port}/api (WS: ws://localhost:${port}/ws)`)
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

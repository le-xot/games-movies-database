import { WsEvents } from '@gmdb/contract'
import { Elysia } from 'elysia'
import { clientIp } from '@backend/gateway/rate-limit'
import { isOriginAllowed } from '@backend/utils/cors-origins'
import { Logger } from '@backend/utils/logger'
import type { DomainEvents } from '@backend/utils/domain-events'

const wsLogger = new Logger('WS')

/** Все клиенты сидят в одной комнате: события широковещательные. */
export const WS_TOPIC = 'ws'
export const WS_PATH = '/ws'

const FORBIDDEN = 'origin not allowed'
const TOO_MANY_CONNECTIONS = 'too many websocket connections'
export const MAX_WS_CONNECTIONS = 500
export const MAX_WS_CONNECTIONS_PER_IP = 20
const WS_MAX_PAYLOAD_BYTES = 1024
const WS_IDLE_TIMEOUT_SECONDS = 120

export interface CloseableWs {
  close(code?: number, reason?: string): void
}

export interface WsRegistry {
  add(ws: CloseableWs): void
  delete(ws: CloseableWs): void
  size(): number
  closeAll(code?: number, reason?: string): void
}

/**
 * Реестр активных WebSocket-подключений.
 *
 * `Bun.serve.stop(false)` не завершается, пока висят открытые сокеты, поэтому
 * на graceful shutdown закрываем их явно с кодом `1001 Going Away` — клиенты
 * сразу переподключаются к новой реплике и догоняют состояние через resync.
 */
export function createWsRegistry(): WsRegistry {
  const clients = new Set<CloseableWs>()

  return {
    add(ws) {
      clients.add(ws)
    },
    delete(ws) {
      clients.delete(ws)
    },
    size() {
      return clients.size
    },
    closeAll(code = 1001, reason = 'Server shutting down') {
      for (const client of clients) {
        try {
          client.close(code, reason)
        } catch (error) {
          wsLogger.warn(`Failed to close socket: ${String(error)}`)
        }
      }
      clients.clear()
    },
  }
}

export interface WsOptions {
  corsOrigins: string[]
  registry?: WsRegistry | undefined
  maxConnections?: number
  maxConnectionsPerIp?: number
}

/**
 * Native WebSocket на `Bun.serve`: без socket.io и engine.io.
 *
 * Клиент ничего не отправляет — только слушает, поэтому `message` пустой.
 * Origin и лимиты подключений проверяются в `beforeHandle` до апгрейда.
 */
export function wsRoutes({
  corsOrigins,
  registry,
  maxConnections = MAX_WS_CONNECTIONS,
  maxConnectionsPerIp = MAX_WS_CONNECTIONS_PER_IP,
}: WsOptions) {
  let totalConnections = 0
  const connectionsByIp = new Map<string, number>()
  const socketIps = new WeakMap<CloseableWs, string>()

  return new Elysia({ name: 'ws' }).ws(WS_PATH, {
    maxPayloadLength: WS_MAX_PAYLOAD_BYTES,
    idleTimeout: WS_IDLE_TIMEOUT_SECONDS,
    beforeHandle({ request, set }) {
      const origin = request.headers.get('origin') ?? undefined

      if (!isOriginAllowed(origin, corsOrigins)) {
        set.status = 403

        return FORBIDDEN
      }

      const ip = clientIp(request)
      const activeTotal = registry ? registry.size() : totalConnections
      const activeForIp = connectionsByIp.get(ip) ?? 0
      if (activeTotal >= maxConnections || activeForIp >= maxConnectionsPerIp) {
        set.status = 429

        return TOO_MANY_CONNECTIONS
      }

      return undefined
    },
    open(ws) {
      // Elysia создаёт новую обёртку `ElysiaWS` на каждый колбэк (`open` и `close`),
      // поэтому в реестре храним `ws.raw` — стабильную ссылку на Bun `ServerWebSocket`.
      const ip = clientIp(ws.data.request)
      socketIps.set(ws.raw, ip)
      totalConnections += 1
      connectionsByIp.set(ip, (connectionsByIp.get(ip) ?? 0) + 1)
      registry?.add(ws.raw)
      ws.subscribe(WS_TOPIC)
    },
    message() {
      // Клиент ничего не отправляет: события идут только от сервера.
    },
    close(ws) {
      const ip = socketIps.get(ws.raw)
      if (ip !== undefined) {
        socketIps.delete(ws.raw)
        totalConnections = Math.max(0, totalConnections - 1)
        const nextCount = (connectionsByIp.get(ip) ?? 1) - 1
        if (nextCount <= 0) {
          connectionsByIp.delete(ip)
        } else {
          connectionsByIp.set(ip, nextCount)
        }
      }
      registry?.delete(ws.raw)
      ws.unsubscribe(WS_TOPIC)
    },
  })
}

/** Куда публиковать: в Elysia это `app.server`, у которого есть `publish`. */
export interface WsPublisher {
  publish(topic: string, data: string): void
}

export interface WsBridgeOptions {
  emitter: Pick<DomainEvents, 'on'>
  /** Сервер появляется только после `listen()`, поэтому берём его лениво. */
  publisher: () => WsPublisher | undefined
  /** Опциональный колбэк для метрик опубликованных событий. */
  onPublished?: (event: string) => void
}

/**
 * Мост «доменное событие → кадр в сокеты». Доменные сервисы продолжают звать
 * `emitWs(...)`, а гейтвей просто перекладывает те же события в WebSocket.
 */
export function bridgeWsEvents({ emitter, publisher, onPublished }: WsBridgeOptions) {
  for (const event of Object.values(WsEvents)) {
    emitter.on(event, (payload: unknown) => {
      try {
        const pub = publisher()
        if (!pub) return
        pub.publish(WS_TOPIC, JSON.stringify({ event, payload }))
        onPublished?.(event)
      } catch (error) {
        wsLogger.warn(`Failed to publish ${event}: ${String(error)}`)
      }
    })
  }
}

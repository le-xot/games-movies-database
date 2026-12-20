import { Logger } from '@backend/utils/logger'

const wsLogger = new Logger('WS')
import { WsEvents } from '@gmdb/contract'
import { Elysia } from 'elysia'
import { isOriginAllowed } from '@backend/utils/cors-origins'
import type { DomainEvents } from '@backend/utils/domain-events'

/** Все клиенты сидят в одной комнате: события широковещательные. */
export const WS_TOPIC = 'ws'
export const WS_PATH = '/ws'

const FORBIDDEN = 'origin not allowed'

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
          wsLogger.warn(`не удалось закрыть сокет: ${String(error)}`)
        }
      }
      clients.clear()
    },
  }
}

export interface WsOptions {
  corsOrigins: string[]
  registry?: WsRegistry | undefined
}

/**
 * Native WebSocket на `Bun.serve`: без socket.io и engine.io.
 *
 * Клиент ничего не отправляет — только слушает, поэтому `message` пустой.
 * Origin проверяется в `beforeHandle`: он выполняется до апгрейда, то есть
 * чужой сайт не получит даже открытого соединения.
 */
export function wsRoutes({ corsOrigins, registry }: WsOptions) {
  return new Elysia({ name: 'ws' }).ws(WS_PATH, {
    beforeHandle({ request, set }) {
      const origin = request.headers.get('origin') ?? undefined

      if (!isOriginAllowed(origin, corsOrigins)) {
        set.status = 403

        return FORBIDDEN
      }

      return undefined
    },
    open(ws) {
      // Elysia создаёт новую обёртку `ElysiaWS` на каждый колбэк (`open` и `close`),
      // поэтому в реестре храним `ws.raw` — стабильную ссылку на Bun `ServerWebSocket`.
      registry?.add(ws.raw)
      ws.subscribe(WS_TOPIC)
    },
    message() {
      // Клиент ничего не отправляет: события идут только от сервера.
    },
    close(ws) {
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
        wsLogger.warn(`не удалось отправить ${event}: ${String(error)}`)
      }
    })
  }
}

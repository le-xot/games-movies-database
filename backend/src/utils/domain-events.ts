import { Logger } from '@backend/utils/logger'
import type { WsEventMap } from '@gmdb/contract'

const eventsLogger = new Logger('DomainEvents')
type Listener = (payload: never) => void

/**
 * Минимальный типизированный эмиттер вместо `@nestjs/event-emitter`.
 *
 * Умеет ровно то, что используют сервисы и мост в WebSocket: подписка и
 * синхронная рассылка. Не роняет прод, если подписчик бросил исключение —
 * одно плохое событие не должно ломать запрос.
 */
export class DomainEvents<TMap extends object = WsEventMap> {
  private readonly listeners = new Map<string, Set<Listener>>()

  on<K extends keyof TMap & string>(event: K, listener: (payload: TMap[K]) => void): this {
    const bucket = this.listeners.get(event) ?? new Set<Listener>()
    bucket.add(listener)
    this.listeners.set(event, bucket)

    return this
  }

  off<K extends keyof TMap & string>(event: K, listener: (payload: TMap[K]) => void): this {
    this.listeners.get(event)?.delete(listener)

    return this
  }

  emit<K extends keyof TMap & string>(event: K, payload: TMap[K]): boolean {
    const bucket = this.listeners.get(event)
    if (!bucket || bucket.size === 0) return false

    for (const listener of bucket) {
      try {
        ;(listener as (value: unknown) => void)(payload)
      } catch (error) {
        eventsLogger.warn(`Listener for ${event} failed: ${String(error)}`)
      }
    }

    return true
  }
}

export function emitWs<K extends keyof WsEventMap>(
  emitter: Pick<DomainEvents, 'emit'>,
  event: K,
  payload: WsEventMap[K],
): boolean {
  return emitter.emit(event, payload)
}

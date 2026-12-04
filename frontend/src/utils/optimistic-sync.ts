export interface OptimisticSyncOptions<K, V> {
  /** Задержка перед отправкой на бэкенд, мс. Повторные клики в этом окне схлопываются. */
  delayMs: number
  /** Применить финальное желаемое значение на сервере. */
  commit: (key: K, value: V) => Promise<void>
  /** Вызывается мгновенно при каждом локальном изменении желаемого значения. */
  onChange: (key: K, value: V) => void
  /** Вызывается, когда локальное состояние совпало с сервером (отмена или успешный commit). */
  onSettled: (key: K) => void
  /** Вызывается при ошибке commit после отката к последнему подтверждённому значению. */
  onError?: (key: K, error: unknown, confirmed: V) => void
  equals?: (a: V, b: V) => boolean
}

interface SyncEntry<V> {
  confirmed: V
  desired: V
  timer: ReturnType<typeof setTimeout> | null
  inFlight: boolean
}

/**
 * Контроллер оптимистичных обновлений с дебаунсом по ключу:
 * - мгновенно обновляет локальное состояние (`onChange`);
 * - ждёт `delayMs` перед запросом на сервер;
 * - если пользователь вернул значение обратно к `confirmed` до отправки — запрос не уходит вовсе;
 * - если во время запроса пришёл ещё один клик — отправляет финальное состояние после завершения первого;
 * - при ошибке откатывается к `confirmed` и вызывает `onError`.
 */
export function createOptimisticSync<K, V>(options: OptimisticSyncOptions<K, V>) {
  const entries = new Map<K, SyncEntry<V>>()
  const equals = options.equals ?? ((a: V, b: V) => Object.is(a, b))

  function clearTimer(entry: SyncEntry<V>) {
    if (entry.timer !== null) {
      clearTimeout(entry.timer)
      entry.timer = null
    }
  }

  function schedule(key: K, entry: SyncEntry<V>) {
    clearTimer(entry)
    entry.timer = setTimeout(() => {
      void flush(key)
    }, options.delayMs)
  }

  async function flush(key: K) {
    const entry = entries.get(key)
    if (!entry || entry.inFlight) return

    clearTimer(entry)

    if (equals(entry.desired, entry.confirmed)) {
      entries.delete(key)
      options.onSettled(key)
      return
    }

    const target = entry.desired
    entry.inFlight = true

    try {
      await options.commit(key, target)
      entry.confirmed = target
    } catch (error) {
      const confirmed = entry.confirmed
      clearTimer(entry)
      entries.delete(key)
      options.onSettled(key)
      options.onError?.(key, error, confirmed)
      return
    } finally {
      entry.inFlight = false
    }

    const latest = entries.get(key)
    if (!latest) return

    if (equals(latest.desired, latest.confirmed)) {
      entries.delete(key)
      options.onSettled(key)
    } else {
      schedule(key, latest)
    }
  }

  function set(key: K, input: { confirmed: V; desired: V }) {
    let entry = entries.get(key)
    if (!entry) {
      entry = {
        confirmed: input.confirmed,
        desired: input.desired,
        timer: null,
        inFlight: false,
      }
      entries.set(key, entry)
    } else {
      entry.desired = input.desired
    }

    options.onChange(key, entry.desired)

    if (entry.inFlight) return

    if (equals(entry.desired, entry.confirmed)) {
      clearTimer(entry)
      entries.delete(key)
      options.onSettled(key)
      return
    }

    schedule(key, entry)
  }

  function cancelAll() {
    for (const entry of entries.values()) {
      clearTimer(entry)
    }
    entries.clear()
  }

  return {
    set,
    cancelAll,
  }
}

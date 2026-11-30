import { Logger } from '@backend/utils/logger'

export interface ShutdownDeps {
  markDraining(): void
  closeSockets(): void
  stopServer(): Promise<unknown>
  closeContainer(): Promise<void>
  exit(code: number): void
  /** Пауза после перевода readiness в 503, чтобы Traefik снял реплику с балансировки. */
  drainDelayMs?: number
  /** Жёсткий предел на весь shutdown (меньше `stop_grace_period` в compose). */
  forceExitTimeoutMs?: number
}

const DEFAULT_DRAIN_DELAY_MS = 5_000
const DEFAULT_FORCE_EXIT_TIMEOUT_MS = 25_000

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve()

  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Идемпотентный graceful shutdown:
 * 1) переводит `/api/health/ready` в 503 и выдерживает паузу drain для Traefik;
 * 2) закрывает активные WebSocket-соединения с `1001 Going Away` (иначе
 *    `Bun.serve.stop(false)` ждёт их до `SIGKILL`);
 * 3) дожидается in-flight HTTP-запросов и закрывает пулы БД/Redis.
 */
export function createShutdownHandler(deps: ShutdownDeps) {
  const logger = new Logger('Shutdown')
  const drainDelayMs = deps.drainDelayMs ?? DEFAULT_DRAIN_DELAY_MS
  const forceExitTimeoutMs = deps.forceExitTimeoutMs ?? DEFAULT_FORCE_EXIT_TIMEOUT_MS

  let inProgress: Promise<void> | null = null

  return function shutdown(signal: string): Promise<void> {
    if (inProgress) return inProgress

    inProgress = (async () => {
      logger.log(`Получен ${signal}, начинаю drain`)
      const guard = setTimeout(() => {
        logger.error(`Shutdown не уложился в ${forceExitTimeoutMs} мс — принудительный выход`)
        deps.exit(1)
      }, forceExitTimeoutMs)
      guard.unref?.()

      try {
        deps.markDraining()
        await sleep(drainDelayMs)
        deps.closeSockets()
        await deps.stopServer()
        await deps.closeContainer()

        clearTimeout(guard)
        logger.log('Остановка завершена чисто')
        deps.exit(0)
      } catch (error) {
        clearTimeout(guard)
        logger.error(`Ошибка при остановке: ${String(error)}`)
        deps.exit(1)
      }
    })()

    return inProgress
  }
}

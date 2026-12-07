import { timingSafeEqual } from 'node:crypto'

/**
 * Сравнение секретов в постоянном времени: `===` утекает длиной совпавшего
 * префикса. Одна реализация для API-ключа `/twir` и секрета вебхука Telegram;
 * обе точки — единственная защита внешнего входа.
 */
export function secretsMatch(provided: unknown, expected: string | null | undefined): boolean {
  if (!expected || typeof provided !== 'string') {
    return false
  }

  const providedBuf = Buffer.from(provided, 'utf8')
  const expectedBuf = Buffer.from(expected, 'utf8')
  if (providedBuf.byteLength !== expectedBuf.byteLength) {
    return false
  }

  return timingSafeEqual(providedBuf, expectedBuf)
}

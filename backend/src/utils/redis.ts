import type { RedisClient } from 'bun'

export type RedisSender = Pick<RedisClient, 'send'>

/**
 * Сколько ждём Redis. Клиент Bun переподключается десятками секунд, и без
 * ограничения «fail-open» превращается в зависший запрос: замерено ~31 с на
 * первом обращении после падения Redis.
 */
export const REDIS_TIMEOUT_MS = 250

export function withRedisTimeout<T>(promise: Promise<T>, ms = REDIS_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined

  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Redis не ответил вовремя')), ms)
  })

  // Проигравшая гонку ветка не должна всплыть как unhandledRejection.
  promise.catch(() => {})

  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

export function redisSend(
  client: RedisSender,
  command: string,
  args: string[],
  timeoutMs = REDIS_TIMEOUT_MS,
): Promise<unknown> {
  return withRedisTimeout(client.send(command, args) as Promise<unknown>, timeoutMs)
}

/** Fail-closed Redis dedup claim: returns false when already claimed or when Redis fails. */
export async function claimRedisKey(
  client: RedisSender,
  key: string,
  ttlSeconds: number,
  onError?: (error: unknown) => void,
): Promise<boolean> {
  try {
    const result = await redisSend(client, 'SET', [key, '1', 'EX', String(ttlSeconds), 'NX'])
    return result === 'OK'
  } catch (error) {
    onError?.(error)
    return false
  }
}

export async function deleteRedisKey(
  client: RedisSender,
  key: string,
  onError?: (error: unknown) => void,
): Promise<void> {
  try {
    await redisSend(client, 'DEL', [key])
  } catch (error) {
    onError?.(error)
  }
}

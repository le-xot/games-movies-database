import { TooManyRequestsError } from '@backend/utils/errors'
import { RATE_LIMITS, type RateLimitConfig } from '@backend/utils/rate-limits'
import type { RateLimitResult } from '@backend/utils/rate-limit'

/**
 * Что гейтвею нужно от лимитера. Реализация на Redis живёт в
 * `utils/rate-limit.ts` и шарится со старым Nest-слоем.
 */
export interface RateLimiter {
  hit(key: string, config: RateLimitConfig): Promise<RateLimitResult>
}

/**
 * IP клиента за reverse proxy (Traefik):
 * 1. `X-Real-Ip` — выставляется и перезаписывается прокси.
 * 2. Последний (правый) хоп `X-Forwarded-For` — его дописывает прокси; брать
 *    первый нельзя, иначе клиент подделывает заголовок и обходит rate limit.
 * 3. Fallback от сокета сервера (dev / прямые запросы).
 */
export function clientIp(request: Request, fallback?: string | undefined): string {
  const realIp = request.headers.get('x-real-ip')?.trim()
  if (realIp) return realIp

  const forwarded = request.headers.get('x-forwarded-for')
  if (forwarded) {
    const hops = forwarded
      .split(',')
      .map((hop) => hop.trim())
      .filter(Boolean)
    const last = hops.at(-1)
    if (last) return last
  }

  return fallback || 'unknown'
}

/**
 * Проверяет лимит и бросает 429 с `Retry-After`. Ключ повторяет формат старого
 * слоя (`rl:<контроллер>.<метод>:<ip>`), чтобы окна не разъезжались при переезде.
 */
export async function enforceRateLimit(
  limiter: RateLimiter,
  options: {
    request: Request
    route: string
    config: RateLimitConfig
    ip?: string | undefined
  },
): Promise<void> {
  const { request, route, config, ip } = options
  const key = `rl:${route}:${clientIp(request, ip)}`
  const { allowed, retryAfterSeconds } = await limiter.hit(key, config)

  if (!allowed) {
    throw new TooManyRequestsError('Превышен лимит запросов', {
      'retry-after': String(retryAfterSeconds),
    })
  }
}

/**
 * Минимальный контекст роута, который нужен лимитеру. `route` — путь,
 * зарегистрированный в роутере (`/records/:id`), а не URL запроса: ключ не
 * должен зависеть от параметров.
 */
export interface RateLimitContext {
  request: Request
  route?: string
  server?: { requestIP: (request: Request) => { address: string } | null } | null
}

/**
 * Единственный способ закрыть роут лимитом. Ключ — реальный метод и путь
 * (`rl:GET /records:1.2.3.4`), а не имя Nest-контроллера: название роута и
 * лимит живут в одном месте и не расходятся при переименовании.
 */
export function rateLimitGuard(
  limiter: RateLimiter,
  defaultConfig: RateLimitConfig = RATE_LIMITS.public,
) {
  return (ctx: RateLimitContext, config: RateLimitConfig = defaultConfig): Promise<void> =>
    enforceRateLimit(limiter, {
      request: ctx.request,
      route: `${ctx.request.method} ${ctx.route || new URL(ctx.request.url).pathname}`,
      config,
      ip: ctx.server?.requestIP(ctx.request)?.address,
    })
}

import { jwtVerify } from 'jose'
import type { Authenticator, GatewayUser } from '@backend/gateway/auth'

export type AuthenticatorUser = GatewayUser & { tokenVersion?: number }

export interface JwtAuthenticatorOptions {
  secret: string
  users: { getById(id: string): Promise<AuthenticatorUser | null> }
}

/**
 * Проверка сессионного JWT из cookie `token`.
 *
 * Токены подписаны алгоритмом HS256 — проверяем через `jose` с явным пиннингом
 * алгоритма и сверяем `tv` (`tokenVersion`) с БД для серверной ревокации.
 *
 * Любая проблема с токеном — это «гость», а не ошибка: решение, отдавать 401,
 * принимает роут (`requireUser`).
 */
export function createJwtAuthenticator({ secret, users }: JwtAuthenticatorOptions): Authenticator {
  const key = new TextEncoder().encode(secret)

  return {
    async resolve(token: string): Promise<GatewayUser | null> {
      try {
        const { payload } = await jwtVerify(token, key, { algorithms: ['HS256'] })
        if (typeof payload['id'] !== 'string') return null

        const user = await users.getById(payload['id'])
        if (!user) return null

        const expectedVersion = user.tokenVersion ?? 0
        const tokenVersion = typeof payload['tv'] === 'number' ? payload['tv'] : 0
        if (tokenVersion !== expectedVersion) return null

        const { tokenVersion: _ignored, ...gatewayUser } = user
        return gatewayUser
      } catch {
        return null
      }
    },
  }
}

import { UserRole } from '@gmdb/contract'
import { t } from 'elysia'
import { ForbiddenError, UnauthorizedError } from '@backend/utils/errors'

/**
 * Схемы пользователя. Имена (`UserEntity`, `UserRole`) и набор полей повторяют
 * то, что генерировал Nest: от них зависит `$ref` в контракте и типы фронта.
 */
const userRoleSchema = t.Enum(UserRole)

export const UserEntity = t.Object({
  id: t.String(),
  login: t.String(),
  role: userRoleSchema,
  profileImageUrl: t.String(),
  color: t.String(),
  hasCustomAvatar: t.Boolean(),
  // Косметика: id из каталога `@gmdb/contract`, `null` — без рамки.
  avatarFrameId: t.Nullable(t.String()),
  createdAt: t.String(),
})

export const authModels = { UserRole: userRoleSchema, UserEntity }

export const USER_ROLES = [UserRole.USER, UserRole.ADMIN] as const
export const ADMIN_ROLES = [UserRole.ADMIN] as const

/** Пользователь в том виде, в каком его видит HTTP-слой. */
export type GatewayUser = typeof UserEntity.static

/**
 * Что гейтвею нужно от аутентификации. Реализация (JWT + поиск пользователя)
 * живёт снаружи и подставляется в composition root.
 */
export interface Authenticator {
  resolve(token: string): Promise<GatewayUser | null>
}

/** Достаёт все значения cookie с заданным именем из заголовка запроса. */
export function readAllCookies(header: string | null, name: string): string[] {
  if (!header) return []

  const values: string[] = []
  for (const part of header.split(';')) {
    const separator = part.indexOf('=')
    if (separator === -1) continue
    if (part.slice(0, separator).trim() !== name) continue

    const raw = part.slice(separator + 1).trim()

    // Express-cookie, которым пользовался Nest, при битом percent-encoding
    // отдавал сырое значение. `decodeURIComponent` бросает — и весь роут
    // превращался в 500.
    try {
      values.push(decodeURIComponent(raw))
    } catch {
      values.push(raw)
    }
  }

  return values
}

/** Достаёт первое значение cookie из заголовка запроса. */
export function readCookie(header: string | null, name: string): string | undefined {
  return readAllCookies(header, name)[0]
}

const MAX_TOKEN_COOKIES = 4

/**
 * Резолвит пользователя по cookie `token`, но никогда не бросает.
 * Перебирает уникальные `token` в заголовке (например, при сосуществовании старой
 * и `Partitioned` cookie) до первого валидного с ограничением числа попыток.
 */
export async function resolveUser(
  auth: Authenticator,
  request: Request,
): Promise<GatewayUser | null> {
  const uniqueTokens = [
    ...new Set(readAllCookies(request.headers.get('cookie'), 'token').filter(Boolean)),
  ].slice(0, MAX_TOKEN_COOKIES)
  for (const token of uniqueTokens) {
    const user = await auth.resolve(token)
    if (user) return user
  }

  return null
}

export function requireUser(user: GatewayUser | null): GatewayUser {
  if (!user) throw new UnauthorizedError()

  return user
}

/**
 * Закрывает роут: берёт пользователя из cookie `token` и, если роли заданы,
 * проверяет их. Единственный канон для «auth → роли» — вместо склейки
 * `requireRole(requireUser(await resolveUser(...)))` в каждом хендлере.
 */
export async function requireAuthenticated(
  auth: Authenticator,
  request: Request,
  allowedRoles?: readonly GatewayUser['role'][],
): Promise<GatewayUser> {
  const user = requireUser(await resolveUser(auth, request))

  return allowedRoles ? requireRole(user, allowedRoles) : user
}

/** Повторяет RolesGuard: чужую роль отбиваем 403, как это делал Nest. */
export function requireRole(
  user: GatewayUser,
  allowed: readonly GatewayUser['role'][],
): GatewayUser {
  if (!allowed.includes(user.role)) throw new ForbiddenError()

  return user
}

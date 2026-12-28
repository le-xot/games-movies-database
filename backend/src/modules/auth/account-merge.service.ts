import { randomBytes } from 'node:crypto'
import { AccountPlatform, UserRole } from '@gmdb/contract'
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
} from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'
import { deleteRedisKey, redisSend, type RedisSender } from '@backend/utils/redis'
import type { AuthService } from '@backend/modules/auth/auth.service'
import type { UserService } from '@backend/modules/user/user.service'
import type {
  MergeAccountSummary,
  MergeUsersResult,
  PendingMergeConflicts,
  UserDomain,
} from '@backend/modules/user/user.types'

export const ACCOUNT_MERGE_KEY_PREFIX = 'auth:merge'
export const ACCOUNT_MERGE_TTL_SECONDS = 600

const VALID_PLATFORMS = new Set<string>(Object.values(AccountPlatform))

interface StoredMergeTicket {
  initiatorUserId: string
  otherUserId: string
  triggerPlatform: AccountPlatform
  triggerPlatformUserId: string
  expiresAt: string
}

export interface PendingAccountMergeDomain {
  triggerPlatform: AccountPlatform
  expiresAt: string
  current: MergeAccountSummary
  other: MergeAccountSummary
  conflicts: PendingMergeConflicts
}

export interface ConfirmAccountMergeDomain {
  user: UserDomain
  result: MergeUsersResult
  sessionToken: string
}

function parseTicket(raw: unknown): StoredMergeTicket | null {
  if (typeof raw !== 'string' || !raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const record = parsed as Record<string, unknown>
    if (
      typeof record.initiatorUserId !== 'string' ||
      typeof record.otherUserId !== 'string' ||
      typeof record.triggerPlatform !== 'string' ||
      !VALID_PLATFORMS.has(record.triggerPlatform) ||
      typeof record.triggerPlatformUserId !== 'string' ||
      !record.triggerPlatformUserId ||
      typeof record.expiresAt !== 'string'
    ) {
      return null
    }
    return {
      initiatorUserId: record.initiatorUserId,
      otherUserId: record.otherUserId,
      triggerPlatform: record.triggerPlatform as AccountPlatform,
      triggerPlatformUserId: record.triggerPlatformUserId,
      expiresAt: record.expiresAt,
    }
  } catch {
    return null
  }
}

/**
 * Управляет одноразовыми тикетами самостоятельного объединения аккаунтов.
 *
 * Тикет создаётся после того, как авторизованный пользователь (`initiatorUserId`)
 * подтвердил владение вторым аккаунтом (`otherUserId`) через OAuth-привязку.
 * Ключ в Redis привязан к `initiatorUserId` и потребляется атомарно через `GETDEL`.
 */
export class AccountMergeService {
  private readonly logger = new Logger(AccountMergeService.name)

  constructor(
    private readonly userService: UserService,
    private readonly authService: AuthService,
    private readonly redis: RedisSender,
  ) {}

  private redisKey(initiatorUserId: string, token: string): string {
    return `${ACCOUNT_MERGE_KEY_PREFIX}:${initiatorUserId}:${token}`
  }

  async createPendingMerge(
    initiatorUserId: string,
    otherUserId: string,
    triggerPlatform: AccountPlatform,
    triggerPlatformUserId: string,
    previousToken?: string,
  ): Promise<string> {
    if (initiatorUserId === otherUserId) {
      throw new BadRequestError('Нельзя объединить аккаунт с самим собой')
    }

    const [initiator, other] = await Promise.all([
      this.userService.getUserById(initiatorUserId),
      this.userService.getUserById(otherUserId),
    ])
    if (!initiator || !other) {
      throw new NotFoundError('Пользователь не найден')
    }
    if (initiator.role === UserRole.ADMIN || other.role === UserRole.ADMIN) {
      throw new ForbiddenError('Объединение аккаунта администратора доступно только в Студии')
    }

    if (previousToken) {
      await deleteRedisKey(this.redis, this.redisKey(initiatorUserId, previousToken))
    }

    const token = randomBytes(32).toString('base64url')
    const expiresAt = new Date(Date.now() + ACCOUNT_MERGE_TTL_SECONDS * 1000).toISOString()
    const payload: StoredMergeTicket = {
      initiatorUserId,
      otherUserId,
      triggerPlatform,
      triggerPlatformUserId,
      expiresAt,
    }

    try {
      await redisSend(this.redis, 'SET', [
        this.redisKey(initiatorUserId, token),
        JSON.stringify(payload),
        'EX',
        String(ACCOUNT_MERGE_TTL_SECONDS),
      ])
    } catch (error) {
      this.logger.warn(`Redis unavailable while creating merge ticket: ${String(error)}`)
      throw new ServiceUnavailableError(
        'Временно не удалось подготовить объединение аккаунтов, попробуйте позже',
      )
    }

    this.logger.log(
      `Created pending account merge initiator=${initiatorUserId} other=${otherUserId} platform=${triggerPlatform}`,
    )

    return token
  }

  async getPendingMerge(
    currentUserId: string,
    token: string,
  ): Promise<PendingAccountMergeDomain | null> {
    if (!token) return null
    const key = this.redisKey(currentUserId, token)

    let raw: unknown
    try {
      raw = await redisSend(this.redis, 'GET', [key])
    } catch (error) {
      this.logger.warn(`Redis unavailable while reading merge ticket: ${String(error)}`)
      throw new ServiceUnavailableError(
        'Временно не удалось загрузить данные объединения, попробуйте позже',
      )
    }

    const ticket = parseTicket(raw)
    if (!ticket || ticket.initiatorUserId !== currentUserId) {
      return null
    }

    const [preview, currentOwner] = await Promise.all([
      this.userService.getMergePreview(ticket.initiatorUserId, ticket.otherUserId),
      this.userService.getUserByPlatformId(ticket.triggerPlatform, ticket.triggerPlatformUserId),
    ])
    if (
      !preview ||
      preview.currentRole === UserRole.ADMIN ||
      preview.otherRole === UserRole.ADMIN ||
      currentOwner?.id !== ticket.otherUserId
    ) {
      await deleteRedisKey(this.redis, key)
      return null
    }

    return {
      triggerPlatform: ticket.triggerPlatform,
      expiresAt: ticket.expiresAt,
      current: preview.current,
      other: preview.other,
      conflicts: preview.conflicts,
    }
  }

  async cancelPendingMerge(currentUserId: string, token: string): Promise<void> {
    if (!token) return
    await deleteRedisKey(this.redis, this.redisKey(currentUserId, token))
  }

  async confirmPendingMerge(
    currentUserId: string,
    token: string,
    targetUserId: string,
  ): Promise<ConfirmAccountMergeDomain> {
    if (!token) {
      throw new BadRequestError('Сессия объединения не найдена или истекла')
    }

    const key = this.redisKey(currentUserId, token)
    let raw: unknown
    try {
      raw = await redisSend(this.redis, 'GETDEL', [key])
    } catch (error) {
      this.logger.warn(`Redis unavailable while consuming merge ticket: ${String(error)}`)
      throw new ServiceUnavailableError(
        'Временно не удалось завершить объединение аккаунтов, попробуйте позже',
      )
    }

    const ticket = parseTicket(raw)
    if (!ticket || ticket.initiatorUserId !== currentUserId) {
      throw new BadRequestError('Сессия объединения истекла. Привяжите сервис заново.')
    }

    if (targetUserId !== ticket.initiatorUserId && targetUserId !== ticket.otherUserId) {
      throw new BadRequestError('Некорректный выбор основного аккаунта')
    }

    const sourceUserId =
      targetUserId === ticket.initiatorUserId ? ticket.otherUserId : ticket.initiatorUserId

    const result = await this.userService.mergeUsers(targetUserId, sourceUserId, {
      forbidAdmin: true,
      requiredAccountOwnership: {
        userId: ticket.otherUserId,
        platform: ticket.triggerPlatform,
        platformUserId: ticket.triggerPlatformUserId,
      },
    })

    const [user, sessionToken] = await Promise.all([
      this.userService.getUserById(targetUserId),
      this.authService.issueSessionToken(targetUserId),
    ])
    if (!user || !sessionToken) {
      throw new NotFoundError('Пользователь не найден')
    }

    this.logger.log(
      `Self-service account merge completed initiator=${currentUserId} target=${targetUserId} source=${sourceUserId}`,
    )

    return { user, result, sessionToken }
  }
}

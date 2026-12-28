import { UserRole, WsEvents, type UpdateUsersPayload } from '@gmdb/contract'
import {
  earnedAvatarFrames,
  mergeUnlockedFrames,
} from '@backend/modules/user/customization.achievements'
import { emitWs } from '@backend/utils/domain-events'
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'
import type { AvatarService } from '@backend/modules/avatar/avatar.service'
import type { DrizzleCustomizationStatsRepository } from '@backend/modules/user/repositories/drizzle-customization-stats.repository'
import type { DrizzleUserRepository } from '@backend/modules/user/repositories/drizzle-user.repository'
import type {
  LinkPlatformData,
  LinkPlatformResult,
  MergePreviewData,
  MergeUsersOptions,
  MergeUsersResult,
  OwnerProfileDomain,
  UpdateCustomizationData,
  UserCustomization,
  UserDomain,
  UserWithAccounts,
} from '@backend/modules/user/user.types'
import type { DomainEvents } from '@backend/utils/domain-events'
import type { AccountPlatform } from '@gmdb/contract'

export class UserService {
  private readonly logger = new Logger(UserService.name)

  constructor(
    private readonly userRepository: DrizzleUserRepository,
    private readonly eventEmitter: DomainEvents,
    private readonly avatarService: AvatarService,
    private readonly customizationStats: DrizzleCustomizationStatsRepository,
  ) {}

  private emitUserUpdate(userId: string, action: UpdateUsersPayload['action']) {
    emitWs(this.eventEmitter, WsEvents.UPDATE_USERS, {
      userId,
      action,
    })
  }

  private async safeGenerateDefaultAvatar(
    userId: string,
    login: string,
    fallback: string,
  ): Promise<string> {
    try {
      return await this.avatarService.generateAndStoreDefaultAvatar(userId, login)
    } catch (e) {
      this.logger.error(`Failed to generate default avatar for userId=${userId}`, e)
      return fallback
    }
  }

  async upsertUser(
    platformId: string,
    data: {
      login: string
      role?: UserRole | undefined
      platformAvatar?: string | undefined
      color?: string | undefined
    },
    platform: AccountPlatform,
  ): Promise<UserDomain> {
    const foundUser = await this.userRepository.findByPlatformId(platform, platformId)

    if (foundUser) {
      if (foundUser.hasCustomAvatar || foundUser.profileImageUrl) {
        const nextRole =
          data.role !== undefined && data.role !== foundUser.role ? data.role : undefined
        const nextColor =
          data.color !== undefined && data.color !== foundUser.color ? data.color : undefined
        if (nextRole === undefined && nextColor === undefined) {
          return foundUser
        }
        const updatedUser = await this.userRepository.update(foundUser.id, {
          role: nextRole,
          color: nextColor,
        })
        this.emitUserUpdate(foundUser.id, 'updated')
        return updatedUser
      }

      const profileImageUrl = await this.safeGenerateDefaultAvatar(
        foundUser.id,
        foundUser.login,
        foundUser.profileImageUrl,
      )
      const updatedUser = await this.userRepository.update(foundUser.id, {
        role: data.role,
        profileImageUrl,
        color: data.color,
      })
      this.emitUserUpdate(foundUser.id, 'updated')
      return updatedUser
    }

    const baseLogin = data.login.trim() || `${platform.toLowerCase()}_user`
    const candidates = [
      baseLogin,
      `${baseLogin}_${platform.toLowerCase()}`,
      `${baseLogin}_${crypto.randomUUID().slice(0, 6)}`,
      `${baseLogin}_${crypto.randomUUID().slice(0, 8)}`,
    ]

    let createdUser: UserDomain | null = null
    let resolvedLogin = baseLogin
    for (const candidate of candidates) {
      if (await this.userRepository.findByLogin(candidate)) continue
      try {
        createdUser = await this.userRepository.create({
          login: candidate,
          role: data.role ?? UserRole.USER,
          profileImageUrl: '',
          color: data.color ?? '#333333',
          platform,
          platformUserId: platformId,
          platformLogin: data.login,
          platformAvatar: data.platformAvatar,
        })
        resolvedLogin = candidate
        break
      } catch (error) {
        if (!(error instanceof ConflictError)) throw error
        const raced = await this.userRepository.findByPlatformId(platform, platformId)
        if (raced) return raced
      }
    }
    if (!createdUser) {
      throw new ConflictError('Логин уже занят')
    }

    const profileImageUrl = await this.safeGenerateDefaultAvatar(createdUser.id, resolvedLogin, '')
    const user = await this.userRepository.update(createdUser.id, { profileImageUrl })

    this.emitUserUpdate(user.id, 'created')
    return user
  }

  getUserById(id: string): Promise<UserDomain | null> {
    return this.userRepository.findById(id)
  }

  getUserByPlatformId(
    platform: AccountPlatform,
    platformUserId: string,
  ): Promise<UserDomain | null> {
    return this.userRepository.findByPlatformId(platform, platformUserId)
  }

  getAdminUser(): Promise<UserDomain | null> {
    return this.userRepository.findAdmin()
  }

  getAllUsersWithAccounts(): Promise<UserWithAccounts[]> {
    return this.userRepository.findAllWithAccounts()
  }

  async getOwnerProfile(): Promise<OwnerProfileDomain | null> {
    const admin = await this.userRepository.findAdmin()
    if (!admin) return null

    return {
      login: admin.login,
      profileImageUrl: admin.profileImageUrl,
      avatarFrameId: admin.avatarFrameId,
    }
  }

  async deleteUserById(id: string): Promise<void> {
    const user = await this.userRepository.findById(id)
    if (!user) {
      throw new NotFoundError('User not found')
    }

    await this.userRepository.deleteById(id)
    await this.avatarService.deleteUserAvatars(id)

    this.emitUserUpdate(id, 'deleted')
    this.logger.log(`User deleted userId=${id}`)
  }

  async mergeUsers(
    targetId: string,
    sourceId: string,
    options?: MergeUsersOptions,
  ): Promise<MergeUsersResult> {
    if (targetId === sourceId) {
      throw new BadRequestError('Cannot merge a user with themselves')
    }

    const [target, source] = await Promise.all([
      this.userRepository.findById(targetId),
      this.userRepository.findById(sourceId),
    ])
    if (!target || !source) {
      throw new NotFoundError('User not found')
    }
    if (
      options?.forbidAdmin &&
      (target.role === UserRole.ADMIN || source.role === UserRole.ADMIN)
    ) {
      throw new ForbiddenError('Объединение аккаунта администратора доступно только в Студии')
    }

    const result = await this.userRepository.mergeUsers(targetId, sourceId, options)
    await this.avatarService.deleteUserAvatars(sourceId)

    this.emitUserUpdate(targetId, 'updated')
    this.emitUserUpdate(sourceId, 'deleted')
    this.logger.log(`Users merged sourceId=${sourceId} targetId=${targetId}`)

    return result
  }

  getMergePreview(currentUserId: string, otherUserId: string): Promise<MergePreviewData | null> {
    return this.userRepository.getMergePreview(currentUserId, otherUserId)
  }

  async updateLogin(userId: string, login: string): Promise<UserDomain> {
    const trimmed = login.trim()
    const existing = await this.userRepository.findByLogin(trimmed)
    if (existing && existing.id !== userId) {
      throw new ConflictError('Логин уже занят')
    }

    const current = await this.userRepository.findById(userId)
    if (!current) {
      throw new NotFoundError('User not found')
    }

    const user = await this.userRepository.update(userId, { login: trimmed })
    this.emitUserUpdate(userId, 'updated')
    return user
  }

  async linkPlatformAccount(userId: string, data: LinkPlatformData): Promise<LinkPlatformResult> {
    const existing = await this.userRepository.findByPlatformId(data.platform, data.platformUserId)
    if (existing) {
      if (existing.id === userId) {
        this.logger.warn(
          `linkPlatformAccount: platform ${data.platform}/${data.platformUserId} already linked to userId=${userId}`,
        )
        throw new ConflictError('Этот сервис уже привязан к вашему аккаунту')
      }

      const currentUser = await this.userRepository.findById(userId)
      if (!currentUser) {
        throw new NotFoundError('User not found')
      }
      if (currentUser.role === UserRole.ADMIN || existing.role === UserRole.ADMIN) {
        this.logger.warn(
          `linkPlatformAccount: admin merge forbidden currentUserId=${userId} existingUserId=${existing.id}`,
        )
        throw new ForbiddenError('Объединение аккаунта администратора доступно только в Студии')
      }

      this.logger.log(
        `linkPlatformAccount: conflict detected for ${data.platform}/${data.platformUserId} currentUserId=${userId} existingUserId=${existing.id}`,
      )
      return {
        status: 'conflict',
        existingUserId: existing.id,
        platform: data.platform,
        platformUserId: data.platformUserId,
      }
    }
    const userAccounts = await this.userRepository.findAccountsByUserId(userId)
    if (userAccounts.some((account) => account.platform === data.platform)) {
      this.logger.warn(
        `linkPlatformAccount: userId=${userId} already has platform=${data.platform} linked`,
      )
      throw new ConflictError('Этот сервис уже привязан к вашему аккаунту')
    }
    await this.userRepository.linkPlatformAccount(userId, data)
    this.logger.log(
      `Linked ${data.platform}/${data.platformLogin} (${data.platformUserId}) to userId=${userId}`,
    )
    return { status: 'linked' }
  }

  async unlinkPlatformAccount(userId: string, platform: AccountPlatform): Promise<boolean> {
    const unlinked = await this.userRepository.unlinkPlatformAccount(userId, platform)
    if (unlinked) {
      this.logger.log(`Unlinked ${platform} from userId=${userId}`)
    }
    return unlinked
  }

  async revokeSessions(userId: string): Promise<void> {
    await this.userRepository.incrementTokenVersion(userId)
  }

  getLinkedAccounts(userId: string) {
    return this.userRepository.findAccountsByUserId(userId)
  }

  /**
   * Открывает рамки, условия которых выполнены. Только union: раз открытая
   * рамка не отзывается, даже если админа разжаловали или оценки удалили.
   * Возвращает актуальный список открытых.
   */
  private async unlockEarnedFrames(user: UserDomain): Promise<string[]> {
    const [ratingsCount, maxWordleStreak] = await Promise.all([
      this.customizationStats.countRatings(user.id),
      this.customizationStats.maxWordleStreak(user.id),
    ])

    const unlocked = mergeUnlockedFrames(
      user.unlockedAvatarFrameIds,
      earnedAvatarFrames({ role: user.role, ratingsCount, maxWordleStreak }),
    )
    if (unlocked.join(',') === user.unlockedAvatarFrameIds.join(',')) {
      return user.unlockedAvatarFrameIds
    }

    await this.userRepository.update(user.id, { unlockedAvatarFrameIds: unlocked })

    return unlocked
  }

  /** Состояние косметики для аккаунт-диалога; заодно открывает заработанное. */
  async getCustomization(userId: string): Promise<UserCustomization> {
    const user = await this.userRepository.findById(userId)
    if (!user) {
      throw new NotFoundError('User not found')
    }

    return {
      avatarFrameId: user.avatarFrameId,
      unlockedAvatarFrameIds: await this.unlockEarnedFrames(user),
    }
  }

  /**
   * Косметика профиля. Существование id в каталоге проверяет гейтвей
   * (`isAvatarFrameId`), а вот «открыта ли рамка» знает только домен: для этого
   * нужны оценки и партии Wordle.
   */
  async updateCustomization(userId: string, data: UpdateCustomizationData): Promise<UserDomain> {
    const current = await this.userRepository.findById(userId)
    if (!current) {
      throw new NotFoundError('User not found')
    }

    const unlocked = await this.unlockEarnedFrames(current)
    if (data.avatarFrameId && !unlocked.includes(data.avatarFrameId)) {
      throw new ForbiddenError('Рамка ещё не открыта')
    }

    const user = await this.userRepository.update(userId, {
      avatarFrameId: data.avatarFrameId,
    })

    this.emitUserUpdate(userId, 'updated')
    return user
  }

  async uploadAvatar(userId: string, imageBuffer: Buffer): Promise<UserDomain> {
    const user = await this.userRepository.findById(userId)
    if (!user) {
      throw new NotFoundError('User not found')
    }

    const s3Key = await this.avatarService.processAndStoreAvatar(userId, imageBuffer)
    const updatedUser = await this.userRepository.update(userId, {
      profileImageUrl: s3Key,
      hasCustomAvatar: true,
    })

    this.emitUserUpdate(userId, 'updated')

    return updatedUser
  }

  async deleteAvatar(userId: string): Promise<UserDomain> {
    const user = await this.userRepository.findById(userId)
    if (!user) {
      throw new NotFoundError('User not found')
    }

    const profileImageUrl = await this.avatarService.generateAndStoreDefaultAvatar(
      userId,
      user.login,
    )

    const updatedUser = await this.userRepository.update(userId, {
      profileImageUrl,
      hasCustomAvatar: false,
    })

    this.emitUserUpdate(userId, 'updated')

    return updatedUser
  }
}

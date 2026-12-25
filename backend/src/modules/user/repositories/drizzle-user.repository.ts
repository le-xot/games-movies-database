import crypto from 'node:crypto'
import {
  cocktailBarItems,
  likes,
  recordRatings,
  suggestionOwnerships,
  telegramNotificationChats,
  userAccounts,
  users,
  weatherNotificationSubscriptions,
  wordleGames,
  wordleNotificationSubscriptions,
} from '@gmd/database/schema'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { UserRole } from '@backend/enums'
import { BadRequestError, NotFoundError } from '@backend/utils/errors'
import type { DrizzleService } from '@backend/database/drizzle.service'
import type { AccountPlatform } from '@backend/enums'
import type {
  CreateUserData,
  LinkPlatformData,
  MergeUsersResult,
  UpdateUserData,
  UserDomain,
} from '@backend/modules/user/entities/user-domain.entity'

export class DrizzleUserRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async findByPlatformId(
    platform: AccountPlatform,
    platformUserId: string,
  ): Promise<UserDomain | null> {
    const account = await this.drizzle.db.query.userAccounts.findFirst({
      where: and(
        eq(userAccounts.platform, platform),
        eq(userAccounts.platformUserId, platformUserId),
      ),
      with: { user: true },
    })
    return account?.user ?? null
  }

  async findById(id: string): Promise<UserDomain | null> {
    return (await this.drizzle.db.query.users.findFirst({ where: eq(users.id, id) })) ?? null
  }

  async findByLogin(login: string): Promise<UserDomain | null> {
    return (
      (await this.drizzle.db.query.users.findFirst({
        where: sql`lower(${users.login} COLLATE "pg_c_utf8") = lower(${login.trim()} COLLATE "pg_c_utf8")`,
      })) ?? null
    )
  }

  async create(data: CreateUserData): Promise<UserDomain> {
    return await this.drizzle.db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          id: crypto.randomUUID(),
          login: data.login,
          role: data.role,
          profileImageUrl: data.profileImageUrl,
          color: data.color,
        })
        .returning()

      if (!user) throw new Error('Failed to create user')

      await tx.insert(userAccounts).values({
        userId: user.id,
        platform: data.platform,
        platformUserId: data.platformUserId,
        platformLogin: data.platformLogin,
        platformAvatar: data.platformAvatar,
      })

      return user
    })
  }

  async update(id: string, data: UpdateUserData): Promise<UserDomain> {
    const values: UpdateUserData = Object.fromEntries(
      Object.entries(data).filter(([, value]) => value !== undefined),
    )
    if (Object.keys(values).length === 0) {
      const existing = await this.findById(id)
      if (!existing) throw new Error(`User ${id} not found`)
      return existing
    }
    const [user] = await this.drizzle.db
      .update(users)
      .set(values)
      .where(eq(users.id, id))
      .returning()
    if (!user) throw new Error(`User ${id} not found`)
    return user
  }

  async findAll(): Promise<UserDomain[]> {
    return await this.drizzle.db.select().from(users)
  }

  async findAdmin(): Promise<UserDomain | null> {
    return (
      (await this.drizzle.db.query.users.findFirst({
        where: eq(users.role, UserRole.ADMIN),
        orderBy: [asc(users.createdAt)],
      })) ?? null
    )
  }

  async deleteWithCascade(userId: string): Promise<void> {
    await this.drizzle.db.transaction(async (tx) => {
      await tx.delete(likes).where(eq(likes.userId, userId))
      await tx.delete(suggestionOwnerships).where(eq(suggestionOwnerships.userId, userId))
      await tx.delete(users).where(eq(users.id, userId))
    })
  }

  async linkPlatformAccount(userId: string, data: LinkPlatformData): Promise<void> {
    await this.drizzle.db.insert(userAccounts).values({
      userId,
      platform: data.platform,
      platformUserId: data.platformUserId,
      platformLogin: data.platformLogin,
      platformAvatar: data.platformAvatar,
    })
  }

  async unlinkPlatformAccount(userId: string, platform: AccountPlatform): Promise<boolean> {
    return await this.drizzle.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`user:accounts:${userId}`}))`)

      const accounts = await tx
        .select({ id: userAccounts.id })
        .from(userAccounts)
        .where(eq(userAccounts.userId, userId))

      if (accounts.length <= 1) {
        throw new BadRequestError('Cannot unlink the last account')
      }

      const deleted = await tx
        .delete(userAccounts)
        .where(and(eq(userAccounts.userId, userId), eq(userAccounts.platform, platform)))
        .returning({ id: userAccounts.id })

      if (deleted.length === 0) return false

      await tx
        .update(users)
        .set({ tokenVersion: sql`${users.tokenVersion} + 1` })
        .where(eq(users.id, userId))

      return true
    })
  }

  async incrementTokenVersion(userId: string): Promise<void> {
    await this.drizzle.db
      .update(users)
      .set({ tokenVersion: sql`${users.tokenVersion} + 1` })
      .where(eq(users.id, userId))
  }

  async findAccountsByUserId(userId: string) {
    return await this.drizzle.db.query.userAccounts.findMany({
      where: eq(userAccounts.userId, userId),
    })
  }

  async mergeUsers(targetId: string, sourceId: string): Promise<MergeUsersResult> {
    return await this.drizzle.db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT id FROM users WHERE id IN (${targetId}, ${sourceId}) ORDER BY id FOR UPDATE`,
      )
      const mergedUsers = await tx
        .select()
        .from(users)
        .where(inArray(users.id, [targetId, sourceId]))
      const targetUser = mergedUsers.find((user) => user.id === targetId)
      const sourceUser = mergedUsers.find((user) => user.id === sourceId)
      if (!targetUser || !sourceUser) {
        throw new NotFoundError('User not found')
      }

      const targetAccounts = await tx
        .select({ platform: userAccounts.platform })
        .from(userAccounts)
        .where(eq(userAccounts.userId, targetId))
      const sourceAccounts = await tx
        .select({ id: userAccounts.id, platform: userAccounts.platform })
        .from(userAccounts)
        .where(eq(userAccounts.userId, sourceId))

      const targetPlatforms = new Set(targetAccounts.map((account) => account.platform))
      const conflictingAccounts = sourceAccounts.filter((account) =>
        targetPlatforms.has(account.platform),
      )
      const accountsToMove = sourceAccounts.filter(
        (account) => !targetPlatforms.has(account.platform),
      )

      if (conflictingAccounts.length > 0) {
        await tx.delete(userAccounts).where(
          inArray(
            userAccounts.id,
            conflictingAccounts.map((account) => account.id),
          ),
        )
      }
      if (accountsToMove.length > 0) {
        await tx
          .update(userAccounts)
          .set({ userId: targetId })
          .where(
            inArray(
              userAccounts.id,
              accountsToMove.map((account) => account.id),
            ),
          )
      }

      const targetLikes = await tx
        .select({ recordId: likes.recordId })
        .from(likes)
        .where(eq(likes.userId, targetId))
      const sourceLikes = await tx
        .select({ id: likes.id, recordId: likes.recordId })
        .from(likes)
        .where(eq(likes.userId, sourceId))

      const likedRecordIds = new Set(targetLikes.map((like) => like.recordId))
      const duplicateLikes = sourceLikes.filter((like) => likedRecordIds.has(like.recordId))
      const likesToMove = sourceLikes.filter((like) => !likedRecordIds.has(like.recordId))

      if (duplicateLikes.length > 0) {
        await tx.delete(likes).where(
          inArray(
            likes.id,
            duplicateLikes.map((like) => like.id),
          ),
        )
      }
      if (likesToMove.length > 0) {
        await tx
          .update(likes)
          .set({ userId: targetId })
          .where(
            inArray(
              likes.id,
              likesToMove.map((like) => like.id),
            ),
          )
      }

      const targetRatings = await tx
        .select({ recordId: recordRatings.recordId })
        .from(recordRatings)
        .where(eq(recordRatings.userId, targetId))
      const sourceRatings = await tx
        .select({ id: recordRatings.id, recordId: recordRatings.recordId })
        .from(recordRatings)
        .where(eq(recordRatings.userId, sourceId))

      const ratedRecordIds = new Set(targetRatings.map((rating) => rating.recordId))
      const duplicateRatings = sourceRatings.filter((rating) => ratedRecordIds.has(rating.recordId))
      const ratingsToMove = sourceRatings.filter((rating) => !ratedRecordIds.has(rating.recordId))

      if (duplicateRatings.length > 0) {
        await tx.delete(recordRatings).where(
          inArray(
            recordRatings.id,
            duplicateRatings.map((rating) => rating.id),
          ),
        )
      }
      if (ratingsToMove.length > 0) {
        await tx
          .update(recordRatings)
          .set({ userId: targetId, updatedAt: sql`${recordRatings.updatedAt}` })
          .where(
            inArray(
              recordRatings.id,
              ratingsToMove.map((rating) => rating.id),
            ),
          )
      }

      const movedSuggestions = await tx
        .update(suggestionOwnerships)
        .set({ userId: targetId })
        .where(eq(suggestionOwnerships.userId, sourceId))
        .returning({ id: suggestionOwnerships.id })

      const targetGames = await tx
        .select({ date: wordleGames.date })
        .from(wordleGames)
        .where(eq(wordleGames.userId, targetId))
      const sourceGames = await tx
        .select({ id: wordleGames.id, date: wordleGames.date })
        .from(wordleGames)
        .where(eq(wordleGames.userId, sourceId))

      const playedDates = new Set(targetGames.map((game) => game.date))
      const duplicateGames = sourceGames.filter((game) => playedDates.has(game.date))
      const gamesToMove = sourceGames.filter((game) => !playedDates.has(game.date))

      if (duplicateGames.length > 0) {
        await tx.delete(wordleGames).where(
          inArray(
            wordleGames.id,
            duplicateGames.map((game) => game.id),
          ),
        )
      }
      if (gamesToMove.length > 0) {
        await tx
          .update(wordleGames)
          .set({ userId: targetId })
          .where(
            inArray(
              wordleGames.id,
              gamesToMove.map((game) => game.id),
            ),
          )
      }

      const targetBarItems = await tx
        .select({ ingredientId: cocktailBarItems.ingredientId })
        .from(cocktailBarItems)
        .where(eq(cocktailBarItems.userId, targetId))
      const sourceBarItems = await tx
        .select({ ingredientId: cocktailBarItems.ingredientId })
        .from(cocktailBarItems)
        .where(eq(cocktailBarItems.userId, sourceId))

      if (sourceBarItems.length > 0) {
        const barIngredientIds = new Set(
          [...targetBarItems, ...sourceBarItems].map((item) => item.ingredientId),
        )
        await tx
          .delete(cocktailBarItems)
          .where(inArray(cocktailBarItems.userId, [targetId, sourceId]))
        await tx
          .insert(cocktailBarItems)
          .values([...barIngredientIds].map((ingredientId) => ({ userId: targetId, ingredientId })))
      }

      const [targetChat] = await tx
        .select({ id: telegramNotificationChats.id })
        .from(telegramNotificationChats)
        .where(eq(telegramNotificationChats.userId, targetId))
      const [sourceChat] = await tx
        .select({ id: telegramNotificationChats.id })
        .from(telegramNotificationChats)
        .where(eq(telegramNotificationChats.userId, sourceId))
      if (sourceChat && !targetChat) {
        await tx
          .update(telegramNotificationChats)
          .set({ userId: targetId })
          .where(eq(telegramNotificationChats.id, sourceChat.id))
      }

      if (!targetChat) {
        const [targetWordleSub] = await tx
          .select({ id: wordleNotificationSubscriptions.id })
          .from(wordleNotificationSubscriptions)
          .where(eq(wordleNotificationSubscriptions.userId, targetId))
        const [sourceWordleSub] = await tx
          .select({ id: wordleNotificationSubscriptions.id })
          .from(wordleNotificationSubscriptions)
          .where(eq(wordleNotificationSubscriptions.userId, sourceId))
        if (sourceWordleSub && !targetWordleSub) {
          await tx
            .update(wordleNotificationSubscriptions)
            .set({ userId: targetId })
            .where(eq(wordleNotificationSubscriptions.id, sourceWordleSub.id))
        }

        const [targetWeatherSub] = await tx
          .select({ id: weatherNotificationSubscriptions.id })
          .from(weatherNotificationSubscriptions)
          .where(eq(weatherNotificationSubscriptions.userId, targetId))
        const [sourceWeatherSub] = await tx
          .select({ id: weatherNotificationSubscriptions.id })
          .from(weatherNotificationSubscriptions)
          .where(eq(weatherNotificationSubscriptions.userId, sourceId))
        if (sourceWeatherSub && !targetWeatherSub) {
          await tx
            .update(weatherNotificationSubscriptions)
            .set({ userId: targetId })
            .where(eq(weatherNotificationSubscriptions.id, sourceWeatherSub.id))
        }
      }

      const mergedFrames = Array.from(
        new Set([
          ...(targetUser?.unlockedAvatarFrameIds ?? []),
          ...(sourceUser?.unlockedAvatarFrameIds ?? []),
        ]),
      )
      const framesChanged =
        mergedFrames.length !== (targetUser?.unlockedAvatarFrameIds ?? []).length
      const promoteAdmin =
        sourceUser?.role === UserRole.ADMIN && targetUser?.role !== UserRole.ADMIN

      if (promoteAdmin || framesChanged) {
        await tx
          .update(users)
          .set({
            ...(promoteAdmin ? { role: UserRole.ADMIN } : {}),
            ...(framesChanged ? { unlockedAvatarFrameIds: mergedFrames } : {}),
          })
          .where(eq(users.id, targetId))
      }

      await tx.delete(users).where(eq(users.id, sourceId))

      return {
        accountsMoved: accountsToMove.length,
        accountsDropped: conflictingAccounts.length,
        likesMoved: likesToMove.length,
        likesDropped: duplicateLikes.length,
        ratingsMoved: ratingsToMove.length,
        ratingsDropped: duplicateRatings.length,
        suggestionsMoved: movedSuggestions.length,
        wordleGamesMoved: gamesToMove.length,
        wordleGamesDropped: duplicateGames.length,
      }
    })
  }
}

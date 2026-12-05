import { DrizzleService } from '@backend/database/drizzle.service'
import { WordleGameStatus } from '@backend/enums'
import {
  telegramNotificationChats,
  wordleGames,
  wordleNotificationSubscriptions,
} from '@gmd/database/schema'
import { and, asc, eq, inArray, ne } from 'drizzle-orm'
import type { WordleGameRecord } from '@backend/modules/wordle/repositories/drizzle-wordle.repository'
import type { SelectRow } from '@gmd/database'

export type WordleNotificationSubscriptionRecord = SelectRow<'wordleNotificationSubscriptions'>

export interface WordleNotificationSubscriptionWithChat extends WordleNotificationSubscriptionRecord {
  chatId: string
  telegramUsername: string | null
}

export interface WordleNotificationSettingsPatch {
  morningEnabled?: boolean | undefined
  eveningEnabled?: boolean | undefined
  morningTime?: string | null | undefined
  eveningTime?: string | null | undefined
}

export class DrizzleWordleNotificationRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async findByUserId(userId: string): Promise<WordleNotificationSubscriptionRecord | null> {
    return (
      (await this.drizzle.db.query.wordleNotificationSubscriptions.findFirst({
        where: eq(wordleNotificationSubscriptions.userId, userId),
      })) ?? null
    )
  }

  async findAllWithChats(): Promise<WordleNotificationSubscriptionWithChat[]> {
    const rows = await this.drizzle.db
      .select({
        subscription: wordleNotificationSubscriptions,
        chatId: telegramNotificationChats.chatId,
        telegramUsername: telegramNotificationChats.telegramUsername,
      })
      .from(wordleNotificationSubscriptions)
      .innerJoin(
        telegramNotificationChats,
        eq(wordleNotificationSubscriptions.userId, telegramNotificationChats.userId),
      )

    return rows.map((row) => ({
      ...row.subscription,
      chatId: row.chatId,
      telegramUsername: row.telegramUsername,
    }))
  }

  async upsert(userId: string): Promise<WordleNotificationSubscriptionRecord> {
    const existing = await this.findByUserId(userId)
    if (existing) return existing

    const [created] = await this.drizzle.db
      .insert(wordleNotificationSubscriptions)
      .values({ userId })
      .onConflictDoNothing({ target: wordleNotificationSubscriptions.userId })
      .returning()
    if (created) return created

    const afterConflict = await this.findByUserId(userId)
    if (!afterConflict) throw new Error('Failed to create wordle subscription')
    return afterConflict
  }

  async updateSettings(
    userId: string,
    patch: WordleNotificationSettingsPatch,
  ): Promise<WordleNotificationSubscriptionRecord> {
    const values = Object.fromEntries(
      Object.entries(patch).filter(([, value]) => value !== undefined),
    )

    const existing = await this.findByUserId(userId)
    if (!existing) {
      const [created] = await this.drizzle.db
        .insert(wordleNotificationSubscriptions)
        .values({
          userId,
          morningEnabled: patch.morningEnabled ?? false,
          eveningEnabled: patch.eveningEnabled ?? false,
          morningTime: patch.morningTime ?? null,
          eveningTime: patch.eveningTime ?? null,
        })
        .returning()
      if (!created) throw new Error('Failed to create wordle subscription')
      return created
    }

    if (Object.keys(values).length === 0) return existing

    const [updated] = await this.drizzle.db
      .update(wordleNotificationSubscriptions)
      .set(values)
      .where(eq(wordleNotificationSubscriptions.userId, userId))
      .returning()
    return updated ?? existing
  }

  async deleteByUserId(userId: string): Promise<void> {
    await this.drizzle.db
      .delete(wordleNotificationSubscriptions)
      .where(eq(wordleNotificationSubscriptions.userId, userId))
  }

  async findUserIdsWonOnDate(date: string): Promise<string[]> {
    const rows = await this.drizzle.db
      .selectDistinct({ userId: wordleGames.userId })
      .from(wordleGames)
      .where(and(eq(wordleGames.date, date), eq(wordleGames.status, WordleGameStatus.WON)))
    return rows.map((row) => row.userId)
  }

  async findUserIdsFinishedOnDate(date: string): Promise<string[]> {
    const rows = await this.drizzle.db
      .selectDistinct({ userId: wordleGames.userId })
      .from(wordleGames)
      .where(and(eq(wordleGames.date, date), ne(wordleGames.status, WordleGameStatus.IN_PROGRESS)))
    return rows.map((row) => row.userId)
  }

  async findFinishedGamesByUserIds(userIds: string[]): Promise<WordleGameRecord[]> {
    if (userIds.length === 0) return []
    return await this.drizzle.db
      .select()
      .from(wordleGames)
      .where(
        and(
          inArray(wordleGames.userId, userIds),
          ne(wordleGames.status, WordleGameStatus.IN_PROGRESS),
        ),
      )
      .orderBy(asc(wordleGames.date))
  }
}

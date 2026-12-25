import { WordleGameStatus } from '@gmdb/contract'
import {
  telegramNotificationChats,
  wordleGames,
  wordleNotificationSubscriptions,
} from '@gmdb/database/schema'
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm'
import type { DrizzleService } from '@backend/database/drizzle.service'
import type { SelectRow } from '@gmdb/database'

const FINISHED_STATUSES = [WordleGameStatus.WON, WordleGameStatus.LOST] as const

export type WordleNotificationSubscriptionRecord = SelectRow<'wordleNotificationSubscriptions'>

export interface WordleFinishedGameSummary {
  userId: string
  date: string
  status: WordleGameStatus
  attempts: number
}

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

  async findAllEnabledWithChats(): Promise<WordleNotificationSubscriptionWithChat[]> {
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
      .where(
        or(
          eq(wordleNotificationSubscriptions.morningEnabled, true),
          eq(wordleNotificationSubscriptions.eveningEnabled, true),
        ),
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

    if (Object.keys(values).length === 0) {
      return await this.upsert(userId)
    }

    const [saved] = await this.drizzle.db
      .insert(wordleNotificationSubscriptions)
      .values({
        userId,
        morningEnabled: patch.morningEnabled ?? false,
        eveningEnabled: patch.eveningEnabled ?? false,
        morningTime: patch.morningTime ?? null,
        eveningTime: patch.eveningTime ?? null,
      })
      .onConflictDoUpdate({
        target: wordleNotificationSubscriptions.userId,
        set: values,
      })
      .returning()
    if (!saved) throw new Error('Failed to save wordle subscription')
    return saved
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
      .where(and(eq(wordleGames.date, date), inArray(wordleGames.status, [...FINISHED_STATUSES])))
    return rows.map((row) => row.userId)
  }

  async findFinishedGamesByUserIds(userIds: string[]): Promise<WordleFinishedGameSummary[]> {
    if (userIds.length === 0) return []
    return await this.drizzle.db
      .select({
        userId: wordleGames.userId,
        date: wordleGames.date,
        status: wordleGames.status,
        attempts: sql<number>`jsonb_array_length(${wordleGames.guesses})::int`,
      })
      .from(wordleGames)
      .where(
        and(
          inArray(wordleGames.userId, userIds),
          inArray(wordleGames.status, [...FINISHED_STATUSES]),
        ),
      )
      .orderBy(asc(wordleGames.date), asc(wordleGames.id))
  }
}

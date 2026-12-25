import { WordleGameStatus } from '@gmdb/contract'
import { recordRatings, wordleGames } from '@gmdb/database/schema'
import { and, count, eq, inArray, sql } from 'drizzle-orm'
import { getMoscowDateKey } from '@backend/modules/wordle/wordle.date'
import { computeWordleStats } from '@backend/modules/wordle/wordle.stats'
import type { DrizzleService } from '@backend/database/drizzle.service'

/**
 * Данные для чекпоинтов косметики: сколько оценок поставил пользователь и
 * какая у него максимальная серия побед в Wordle. Серия считается по всем
 * завершённым партиям, `maxStreak` от «сегодня» не зависит.
 */
export class DrizzleCustomizationStatsRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async countRatings(userId: string): Promise<number> {
    const [result] = await this.drizzle.db
      .select({ value: count() })
      .from(recordRatings)
      .where(eq(recordRatings.userId, userId))

    return result?.value ?? 0
  }

  async maxWordleStreak(userId: string): Promise<number> {
    const games = await this.drizzle.db
      .select({
        date: wordleGames.date,
        status: wordleGames.status,
        attempts: sql<number>`jsonb_array_length(${wordleGames.guesses})::int`,
      })
      .from(wordleGames)
      .where(
        and(
          eq(wordleGames.userId, userId),
          inArray(wordleGames.status, [WordleGameStatus.WON, WordleGameStatus.LOST]),
        ),
      )

    return computeWordleStats(
      games.map((game) => ({
        date: game.date,
        status: game.status,
        attempts: game.attempts,
      })),
      getMoscowDateKey(new Date()),
    ).maxStreak
  }
}

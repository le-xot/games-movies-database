import { WordleGameStatus } from '@gmdb/contract'
import { users, wordleGames } from '@gmdb/database/schema'
import { and, asc, eq, inArray, lt, sql } from 'drizzle-orm'
import { MAX_ATTEMPTS } from '@backend/modules/wordle/wordle.stats'
import type { DrizzleService } from '@backend/database/drizzle.service'
import type { SelectRow } from '@gmdb/database'

const FINISHED_STATUSES = [WordleGameStatus.WON, WordleGameStatus.LOST] as const

export type WordleGameRecord = SelectRow<'wordleGames'>

export type WordleGameWithUser = {
  game: WordleGameRecord
  user: Pick<SelectRow<'users'>, 'id' | 'login' | 'profileImageUrl' | 'color' | 'avatarFrameId'>
}

export type WordleFinishedGameSummaryWithUser = {
  game: {
    date: string
    status: WordleGameStatus
    attempts: number
  }
  user: Pick<SelectRow<'users'>, 'id' | 'login' | 'profileImageUrl' | 'color' | 'avatarFrameId'>
}

export class DrizzleWordleRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async closeStaleGames(today: string): Promise<number> {
    const closed = await this.drizzle.db
      .update(wordleGames)
      .set({ status: WordleGameStatus.LOST })
      .where(and(eq(wordleGames.status, WordleGameStatus.IN_PROGRESS), lt(wordleGames.date, today)))
      .returning({ id: wordleGames.id })

    return closed.length
  }

  async findByUserAndDate(userId: string, date: string): Promise<WordleGameRecord | null> {
    return (
      (await this.drizzle.db.query.wordleGames.findFirst({
        where: and(eq(wordleGames.userId, userId), eq(wordleGames.date, date)),
      })) ?? null
    )
  }

  async createGame(data: {
    id: string
    userId: string
    date: string
    answer: string
  }): Promise<WordleGameRecord> {
    const [created] = await this.drizzle.db
      .insert(wordleGames)
      .values(data)
      .onConflictDoNothing()
      .returning()
    if (created) return created

    const existing = await this.findByUserAndDate(data.userId, data.date)
    if (!existing) throw new Error('Не удалось создать партию')
    return existing
  }

  async appendGuess(
    id: string,
    word: string,
    expectedAttempts?: number,
  ): Promise<WordleGameRecord | null> {
    const conditions = [
      eq(wordleGames.id, id),
      eq(wordleGames.status, WordleGameStatus.IN_PROGRESS),
      sql`jsonb_array_length(${wordleGames.guesses}) < ${MAX_ATTEMPTS}`,
    ]
    if (expectedAttempts !== undefined) {
      conditions.push(sql`jsonb_array_length(${wordleGames.guesses}) = ${expectedAttempts}`)
    }

    const [updated] = await this.drizzle.db
      .update(wordleGames)
      .set({
        guesses: sql`${wordleGames.guesses} || jsonb_build_array(${word}::text)`,
        status: sql`CASE
          WHEN ${wordleGames.answer} = ${word} THEN 'WON'::"WordleGameStatus"
          WHEN jsonb_array_length(${wordleGames.guesses}) + 1 >= ${MAX_ATTEMPTS} THEN 'LOST'::"WordleGameStatus"
          ELSE 'IN_PROGRESS'::"WordleGameStatus"
        END`,
      })
      .where(and(...conditions))
      .returning()
    return updated ?? null
  }

  async findFinishedByUser(userId: string): Promise<WordleGameRecord[]> {
    return await this.drizzle.db.query.wordleGames.findMany({
      where: and(
        eq(wordleGames.userId, userId),
        inArray(wordleGames.status, [...FINISHED_STATUSES]),
      ),
      orderBy: asc(wordleGames.date),
    })
  }

  async findFinishedWithUsers(): Promise<WordleFinishedGameSummaryWithUser[]> {
    return await this.drizzle.db
      .select({
        game: {
          date: wordleGames.date,
          status: wordleGames.status,
          attempts: sql<number>`jsonb_array_length(${wordleGames.guesses})::int`,
        },
        user: {
          id: users.id,
          login: users.login,
          profileImageUrl: users.profileImageUrl,
          color: users.color,
          avatarFrameId: users.avatarFrameId,
        },
      })
      .from(wordleGames)
      .innerJoin(users, eq(wordleGames.userId, users.id))
      .where(inArray(wordleGames.status, [...FINISHED_STATUSES]))
      .orderBy(asc(wordleGames.date), asc(wordleGames.id))
  }

  async findFinishedWithUsersByDate(date: string): Promise<WordleGameWithUser[]> {
    return await this.drizzle.db
      .select({
        game: wordleGames,
        user: {
          id: users.id,
          login: users.login,
          profileImageUrl: users.profileImageUrl,
          color: users.color,
          avatarFrameId: users.avatarFrameId,
        },
      })
      .from(wordleGames)
      .innerJoin(users, eq(wordleGames.userId, users.id))
      .where(and(inArray(wordleGames.status, [...FINISHED_STATUSES]), eq(wordleGames.date, date)))
      .orderBy(asc(wordleGames.id))
  }
}

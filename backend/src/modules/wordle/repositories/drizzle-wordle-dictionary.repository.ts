import { wordleDailyWords, wordleWords } from '@gmdb/database/schema'
import { eq } from 'drizzle-orm'
import type { DrizzleService } from '@backend/database/drizzle.service'

export interface WordleWordEntry {
  word: string
  isAnswer: boolean
}

export interface WordleDailyWordEntry {
  date: string
  word: string
}

export interface WordleDictionaryRepository {
  findEnabledWords(): Promise<WordleWordEntry[]>
  findDailyWord(date: string): Promise<string | null>
  findAllDailyWords(): Promise<WordleDailyWordEntry[]>
  claimDailyWord(date: string, word: string): Promise<string>
}

export class DrizzleWordleDictionaryRepository implements WordleDictionaryRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async findEnabledWords(): Promise<WordleWordEntry[]> {
    return await this.drizzle.db
      .select({ word: wordleWords.word, isAnswer: wordleWords.isAnswer })
      .from(wordleWords)
      .where(eq(wordleWords.enabled, true))
  }

  async findDailyWord(date: string): Promise<string | null> {
    const [row] = await this.drizzle.db
      .select({ word: wordleDailyWords.word })
      .from(wordleDailyWords)
      .where(eq(wordleDailyWords.date, date))
      .limit(1)

    return row?.word ?? null
  }

  async findAllDailyWords(): Promise<WordleDailyWordEntry[]> {
    return await this.drizzle.db
      .select({ date: wordleDailyWords.date, word: wordleDailyWords.word })
      .from(wordleDailyWords)
  }

  async claimDailyWord(date: string, word: string): Promise<string> {
    const [inserted] = await this.drizzle.db
      .insert(wordleDailyWords)
      .values({ date, word })
      .onConflictDoNothing({ target: wordleDailyWords.date })
      .returning({ word: wordleDailyWords.word })

    if (inserted) return inserted.word

    const existing = await this.findDailyWord(date)
    if (!existing) throw new Error(`Не удалось закрепить слово дня для ${date}`)
    return existing
  }
}

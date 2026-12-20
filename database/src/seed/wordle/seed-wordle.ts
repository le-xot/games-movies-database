import { drizzle } from 'drizzle-orm/bun-sql'
import { wordleDailyWords, wordleWords } from '../../schema'
import { DEV_WORDLE_WORDS } from './dev-words'
import type { SQL } from 'bun'

const WORD_PATTERN = /^[а-я]{5}$/

function normalizeWord(word: string): string {
  return word.trim().toLowerCase().replace(/ё/g, 'е')
}

/**
 * Бутстрап словаря Вордли и синхронизация сыгранных дат из `wordle_games`.
 *
 * Источник правды — прод-база:
 * - если `wordle_words` пуста (dev / CI / E2E), наполняем минимальным набором слов;
 * - даты из `wordle_games`, которых ещё нет в `wordle_daily_words`, идемпотентно
 *   переносим (`ON CONFLICT DO NOTHING`), чтобы не потерять историю при переезде.
 */
export async function seedWordle(sql: SQL): Promise<boolean> {
  const [counts] = await sql<{ words: number }[]>`select count(*)::int as words from wordle_words`
  const db = drizzle(sql)

  if ((counts?.words ?? 0) === 0) {
    await db
      .insert(wordleWords)
      .values(DEV_WORDLE_WORDS.map(({ word, isAnswer }) => ({ word, isAnswer, enabled: true })))
      .onConflictDoNothing()

    console.log(`✅ Wordle dictionary seeded with dev set: ${DEV_WORDLE_WORDS.length} words`)
  } else {
    console.log('Wordle dictionary already populated, skipping seed')
  }

  const played = await sql<{ date: string; answer: string }[]>`
    select distinct on (g.date) g.date::text as date, g.answer
    from wordle_games g
    left join wordle_daily_words d on d.date = g.date
    where d.date is null
    order by g.date asc, g."createdAt" asc
  `

  if (played.length > 0) {
    const normalized = played
      .map((row) => ({ date: row.date, word: normalizeWord(row.answer) }))
      .filter((row) => WORD_PATTERN.test(row.word))

    if (normalized.length > 0) {
      const uniqueWords = [...new Set(normalized.map((row) => row.word))]

      await db.transaction(async (tx) => {
        await tx
          .insert(wordleWords)
          .values(uniqueWords.map((word) => ({ word, isAnswer: true, enabled: true })))
          .onConflictDoNothing()

        await tx
          .insert(wordleDailyWords)
          .values(normalized)
          .onConflictDoNothing({ target: wordleDailyWords.date })
      })

      console.log(`✅ Migrated ${normalized.length} played dates into wordle_daily_words`)
    }
  }

  return true
}

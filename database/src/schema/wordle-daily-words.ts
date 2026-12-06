import { date, foreignKey, index, pgTable, text } from 'drizzle-orm/pg-core'
import { currentTimestamp } from './defaults'
import { isoTimestamp } from './timestamp'
import { wordleWords } from './wordle-words'

export const wordleDailyWords = pgTable(
  'wordle_daily_words',
  {
    date: date('date').primaryKey(),
    word: text('word').notNull(),
    createdAt: isoTimestamp('createdAt').default(currentTimestamp).notNull(),
  },
  (table) => [
    index('wordle_daily_words_word_idx').on(table.word),
    foreignKey({
      columns: [table.word],
      foreignColumns: [wordleWords.word],
      name: 'wordle_daily_words_word_fkey',
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
  ],
)

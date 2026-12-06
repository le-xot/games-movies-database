import { boolean, index, pgTable, text } from 'drizzle-orm/pg-core'
import { currentTimestamp } from './defaults'
import { isoTimestamp } from './timestamp'

export const wordleWords = pgTable(
  'wordle_words',
  {
    word: text('word').primaryKey(),
    isAnswer: boolean('isAnswer').default(false).notNull(),
    enabled: boolean('enabled').default(true).notNull(),
    createdAt: isoTimestamp('createdAt').default(currentTimestamp).notNull(),
  },
  (table) => [index('wordle_words_answer_enabled_idx').on(table.isAnswer, table.enabled)],
)

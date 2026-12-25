import { date, foreignKey, index, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core'
import { currentTimestamp, emptyJsonbArray } from './defaults'
import { wordleGameStatusEnum } from './enums'
import { bunJsonb } from './jsonb'
import { isoTimestamp } from './timestamp'
import { users } from './users'

export const wordleGames = pgTable(
  'wordle_games',
  {
    id: text('id').primaryKey(),
    userId: text('userId').notNull(),
    date: date('date').notNull(),
    answer: text('answer').notNull(),
    guesses: bunJsonb<string[]>()('guesses').default(emptyJsonbArray).notNull(),
    status: wordleGameStatusEnum('status').default('IN_PROGRESS').notNull(),
    createdAt: isoTimestamp('createdAt').default(currentTimestamp).notNull(),
  },
  (table) => [
    uniqueIndex('wordle_games_userId_date_key').on(table.userId, table.date),
    index('wordle_games_status_date_idx').on(table.status, table.date),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: 'wordle_games_userid_fkey',
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

import { boolean, foreignKey, pgTable, serial, text, uniqueIndex } from 'drizzle-orm/pg-core'
import { currentTimestamp } from './defaults'
import { isoTimestamp } from './timestamp'
import { users } from './users'

export const wordleNotificationSubscriptions = pgTable(
  'wordle_notification_subscriptions',
  {
    id: serial('id').primaryKey(),
    userId: text('userId').notNull(),
    morningEnabled: boolean('morningEnabled').default(true).notNull(),
    eveningEnabled: boolean('eveningEnabled').default(true).notNull(),
    morningTime: text('morningTime'),
    eveningTime: text('eveningTime'),
    createdAt: isoTimestamp('createdAt').default(currentTimestamp).notNull(),
  },
  (table) => [
    uniqueIndex('wordle_notification_subscriptions_userId_key').on(table.userId),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: 'wordle_notification_subscriptions_userid_fkey',
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

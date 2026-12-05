import { foreignKey, pgTable, serial, text, uniqueIndex } from 'drizzle-orm/pg-core'
import { currentTimestamp } from './defaults'
import { isoTimestamp } from './timestamp'
import { users } from './users'

export const telegramNotificationChats = pgTable(
  'telegram_notification_chats',
  {
    id: serial('id').primaryKey(),
    userId: text('userId').notNull(),
    chatId: text('chatId').notNull(),
    telegramUsername: text('telegramUsername'),
    createdAt: isoTimestamp('createdAt').default(currentTimestamp).notNull(),
  },
  (table) => [
    uniqueIndex('telegram_notification_chats_userId_key').on(table.userId),
    uniqueIndex('telegram_notification_chats_chatId_key').on(table.chatId),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: 'telegram_notification_chats_userid_fkey',
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

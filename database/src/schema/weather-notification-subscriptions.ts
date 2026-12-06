import {
  boolean,
  doublePrecision,
  foreignKey,
  integer,
  pgTable,
  serial,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import { currentTimestamp } from './defaults'
import { isoTimestamp } from './timestamp'
import { users } from './users'

export const weatherNotificationSubscriptions = pgTable(
  'weather_notification_subscriptions',
  {
    id: serial('id').primaryKey(),
    userId: text('userId').notNull(),
    enabled: boolean('enabled').default(true).notNull(),
    extended: boolean('extended').default(false).notNull(),
    cityId: integer('cityId').notNull(),
    cityName: text('cityName').notNull(),
    region: text('region'),
    latitude: doublePrecision('latitude').notNull(),
    longitude: doublePrecision('longitude').notNull(),
    timezone: text('timezone').notNull(),
    sendTime: text('sendTime').notNull(),
    createdAt: isoTimestamp('createdAt').default(currentTimestamp).notNull(),
  },
  (table) => [
    uniqueIndex('weather_notification_subscriptions_userId_key').on(table.userId),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: 'weather_notification_subscriptions_userid_fkey',
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

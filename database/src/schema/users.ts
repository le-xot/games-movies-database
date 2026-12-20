import { sql } from 'drizzle-orm'
import { boolean, index, integer, pgTable, text } from 'drizzle-orm/pg-core'
import { currentTimestamp } from './defaults'
import { userRoleEnum } from './enums'
import { isoTimestamp } from './timestamp'

export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    login: text('login').notNull(),
    role: userRoleEnum('role').default('USER').notNull(),
    profileImageUrl: text('profileImageUrl').notNull(),
    color: text('color').default('#333333').notNull(),
    createdAt: isoTimestamp('createdAt').default(currentTimestamp).notNull(),
    hasCustomAvatar: boolean('hasCustomAvatar').default(false).notNull(),
    // Косметика профиля: id из каталога `@gmdb/contract`, без FK — каталог живёт в коде.
    // `null` = без рамки / без бейджа.
    avatarFrameId: text('avatarFrameId'),
    // Открытые рамки-чекпоинты: условие достаточно выполнить один раз.
    unlockedAvatarFrameIds: text('unlockedAvatarFrameIds').array().notNull().default([]),
    // Инкрементируется при logout и отвязке OAuth-провайдера для ревокации JWT.
    tokenVersion: integer('tokenVersion').default(0).notNull(),
  },
  (table) => [
    index('users_login_idx').on(table.login),
    index('users_login_lower_idx').on(sql`lower(${table.login} COLLATE "pg_c_utf8")`),
  ],
)

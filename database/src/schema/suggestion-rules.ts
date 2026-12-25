import { boolean, pgTable } from 'drizzle-orm/pg-core'
import { recordGenreEnum } from './enums'

export const suggestionRules = pgTable('suggestion_rules', {
  genre: recordGenreEnum('genre').primaryKey(),
  permission: boolean('permission').default(true).notNull(),
})

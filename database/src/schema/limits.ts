import { integer, pgTable } from 'drizzle-orm/pg-core'
import { limitTypeEnum } from './enums'

export const limits = pgTable('limits', {
  name: limitTypeEnum('name').primaryKey(),
  quantity: integer('quantity').default(5).notNull(),
})

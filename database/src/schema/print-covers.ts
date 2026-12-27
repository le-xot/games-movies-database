import { index, integer, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core'
import { currentTimestamp } from './defaults'
import { prints } from './prints'
import { isoTimestamp } from './timestamp'

export const printCovers = pgTable(
  'print_covers',
  {
    id: text('id').primaryKey(),
    printId: text('printId')
      .notNull()
      .references(() => prints.id, { onDelete: 'cascade' }),
    storageKey: text('storageKey').notNull(),
    sortOrder: integer('sortOrder').default(0).notNull(),
    createdAt: isoTimestamp('createdAt').default(currentTimestamp).notNull(),
  },
  (table) => [
    index('print_covers_print_id_sort_order_idx').on(table.printId, table.sortOrder),
    uniqueIndex('print_covers_storage_key_key').on(table.storageKey),
  ],
)

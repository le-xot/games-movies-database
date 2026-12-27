import { index, integer, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core'
import { currentTimestamp } from './defaults'
import { prints } from './prints'
import { isoTimestamp } from './timestamp'

export const printFiles = pgTable(
  'print_files',
  {
    id: text('id').primaryKey(),
    printId: text('printId')
      .notNull()
      .references(() => prints.id, { onDelete: 'cascade' }),
    storageKey: text('storageKey').notNull(),
    fileName: text('fileName').notNull(),
    ext: text('ext').notNull(),
    sizeBytes: integer('sizeBytes').notNull(),
    createdAt: isoTimestamp('createdAt').default(currentTimestamp).notNull(),
  },
  (table) => [
    index('print_files_print_id_created_at_idx').on(table.printId, table.createdAt),
    uniqueIndex('print_files_storage_key_key').on(table.storageKey),
  ],
)

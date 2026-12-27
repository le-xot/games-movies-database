import { sql } from 'drizzle-orm'
import { index, integer, pgTable, text, uniqueIndex, type AnyPgColumn } from 'drizzle-orm/pg-core'
import { currentTimestamp } from './defaults'
import { isoTimestamp } from './timestamp'

export const printFolders = pgTable(
  'print_folders',
  {
    id: text('id').primaryKey(),
    parentId: text('parentId').references((): AnyPgColumn => printFolders.id, {
      onDelete: 'restrict',
    }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    sortOrder: integer('sortOrder').default(0).notNull(),
    createdAt: isoTimestamp('createdAt').default(currentTimestamp).notNull(),
    updatedAt: isoTimestamp('updatedAt')
      .default(currentTimestamp)
      .notNull()
      .$onUpdate(() => currentTimestamp),
  },
  (table) => [
    index('print_folders_parent_id_idx').on(table.parentId),
    uniqueIndex('print_folders_root_slug_key')
      .on(table.slug)
      .where(sql`${table.parentId} IS NULL`),
    uniqueIndex('print_folders_parent_slug_key')
      .on(table.parentId, table.slug)
      .where(sql`${table.parentId} IS NOT NULL`),
  ],
)

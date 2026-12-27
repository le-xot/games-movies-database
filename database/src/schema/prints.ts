import { sql } from 'drizzle-orm'
import { index, pgTable, text } from 'drizzle-orm/pg-core'
import { currentTimestamp } from './defaults'
import { printFolders } from './print-folders'
import { isoTimestamp } from './timestamp'

export const prints = pgTable(
  'prints',
  {
    id: text('id').primaryKey(),
    folderId: text('folderId').references(() => printFolders.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    description: text('description'),
    sourceUrl: text('sourceUrl'),
    createdAt: isoTimestamp('createdAt').default(currentTimestamp).notNull(),
    updatedAt: isoTimestamp('updatedAt')
      .default(currentTimestamp)
      .notNull()
      .$onUpdate(() => currentTimestamp),
  },
  (table) => [
    index('prints_folder_id_idx').on(table.folderId),
    index('prints_created_at_idx').on(table.createdAt),
    index('prints_title_lower_idx').on(sql`lower(${table.title} COLLATE "pg_c_utf8")`),
  ],
)

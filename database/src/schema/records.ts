import { sql } from 'drizzle-orm'
import { index, pgTable, serial, text } from 'drizzle-orm/pg-core'
import { currentTimestamp } from './defaults'
import { recordGenreEnum, recordGradeEnum, recordStatusEnum, recordTypeEnum } from './enums'
import { bunJsonb } from './jsonb'
import { isoTimestamp } from './timestamp'

export const records = pgTable(
  'records',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    link: text('link').notNull(),
    posterUrl: text('posterUrl').notNull(),
    status: recordStatusEnum('status').default('QUEUE'),
    type: recordTypeEnum('type').default('WRITTEN'),
    genre: recordGenreEnum('genre'),
    grade: recordGradeEnum('grade'),
    episode: text('episode'),
    createdAt: isoTimestamp('createdAt').default(currentTimestamp).notNull(),
    updatedAt: isoTimestamp('updatedAt')
      .default(currentTimestamp)
      .notNull()
      .$onUpdate(() => currentTimestamp),
    extra: bunJsonb<Record<string, unknown> | null>()('extra'),
  },
  (table) => [
    index('records_title_lower_idx').on(sql`lower(${table.title} COLLATE "pg_c_utf8")`),
    index('records_type_genre_status_idx').on(table.type, table.genre, table.status),
    index('records_type_status_idx').on(table.type, table.status),
    index('records_link_genre_idx').on(table.link, table.genre),
  ],
)

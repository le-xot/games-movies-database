import { index, integer, pgTable, serial, text, uniqueIndex } from 'drizzle-orm/pg-core'
import { currentTimestamp } from './defaults'
import { poe2EventTypeEnum } from './enums'
import { isoTimestamp } from './timestamp'

export const poe2Events = pgTable(
  'poe2_events',
  {
    id: serial('id').primaryKey(),
    type: poe2EventTypeEnum('type').notNull(),
    occurredAt: isoTimestamp('occurredAt').notNull(),
    characterName: text('characterName'),
    characterClass: text('characterClass'),
    level: integer('level'),
    zoneName: text('zoneName'),
    zoneId: text('zoneId'),
    areaLevel: integer('areaLevel'),
    act: integer('act'),
    fingerprint: text('fingerprint').notNull(),
    createdAt: isoTimestamp('createdAt').default(currentTimestamp).notNull(),
  },
  (table) => [
    uniqueIndex('poe2_events_fingerprint_key').on(table.fingerprint),
    index('poe2_events_type_occurred_idx').on(table.type, table.occurredAt),
    index('poe2_events_occurred_idx').on(table.occurredAt),
  ],
)

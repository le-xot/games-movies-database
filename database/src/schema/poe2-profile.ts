import { integer, pgTable, text } from 'drizzle-orm/pg-core'
import { currentTimestamp } from './defaults'
import { isoTimestamp } from './timestamp'

export const poe2Profile = pgTable('poe2_profile', {
  id: text('id').primaryKey(),
  leagueName: text('leagueName').default('Conquerors of Wraeclast (1.0)').notNull(),
  releaseAt: isoTimestamp('releaseAt').notNull(),
  characterName: text('characterName').default('').notNull(),
  characterClass: text('characterClass').default('').notNull(),
  ascendancy: text('ascendancy').default('').notNull(),
  buildName: text('buildName').default('').notNull(),
  buildUrl: text('buildUrl'),
  poeNinjaUrl: text('poeNinjaUrl'),
  note: text('note'),
  currentLevel: integer('currentLevel').default(0).notNull(),
  currentZone: text('currentZone'),
  currentZoneId: text('currentZoneId'),
  currentAreaLevel: integer('currentAreaLevel'),
  lastEventAt: isoTimestamp('lastEventAt'),
  updatedAt: isoTimestamp('updatedAt').default(currentTimestamp).notNull(),
})

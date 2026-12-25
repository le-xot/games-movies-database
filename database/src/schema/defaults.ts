import { sql } from 'drizzle-orm'

export const currentTimestamp = sql`CURRENT_TIMESTAMP`
export const emptyJsonbArray = sql`'[]'::jsonb`

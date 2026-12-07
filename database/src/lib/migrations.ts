import { drizzle } from 'drizzle-orm/bun-sql'
import { migrate } from 'drizzle-orm/bun-sql/migrator'
import { MIGRATIONS_FOLDER } from './connection'
import type { SQL } from 'bun'

export async function runMigrations(client: SQL): Promise<void> {
  await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER })
}

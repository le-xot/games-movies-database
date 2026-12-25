import process from 'node:process'
import { createSqlClient } from './lib/connection'
import { runMigrations } from './lib/migrations'
import type { SQL } from 'bun'

export async function applyMigrations(sql: SQL): Promise<void> {
  console.log('🔌 Applying migrations')
  await runMigrations(sql)
  console.log('✅ Migrations applied')
}

async function main() {
  const sql = createSqlClient()
  if (!sql) return

  try {
    await applyMigrations(sql)
  } catch (error) {
    console.error('❌ Migration failed:', error)
    process.exitCode = 1
  } finally {
    await sql.close()
  }
}

if (import.meta.main) {
  await main()
}

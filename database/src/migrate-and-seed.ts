import process from 'node:process'
import { createSqlClient } from './lib/connection'
import { applyMigrations } from './migrate'
import { runSeed } from './seed/seed'

async function main() {
  const sql = createSqlClient()
  if (!sql) return

  try {
    const migrated = await applyMigrations(sql)
    if (!migrated) {
      process.exitCode = 1
      return
    }

    const seeded = await runSeed(sql)
    if (!seeded) {
      process.exitCode = 1
    }
  } catch (error) {
    console.error('❌ Migration/seed failed:', error)
    process.exitCode = 1
  } finally {
    await sql.close()
  }
}

await main()

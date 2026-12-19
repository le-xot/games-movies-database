import process from 'node:process'
import { createSqlClient } from './lib/connection'
import { runMigrations } from './lib/migrations'
import type { SQL } from 'bun'

export async function applyMigrations(sql: SQL): Promise<boolean> {
  const [prismaRow] = await sql<{ table: string | null }[]>`
    select to_regclass('public._prisma_migrations') as table
  `

  if (prismaRow?.table) {
    const [drizzleRow] = await sql<{ table: string | null }[]>`
      select to_regclass('drizzle.__drizzle_migrations') as table
    `
    const count = drizzleRow?.table
      ? ((
          await sql<{ count: number }[]>`
            select count(*)::int as count from "drizzle"."__drizzle_migrations"
          `
        )[0]?.count ?? 0)
      : 0

    if (!count) {
      console.error(
        'Prisma migration history detected but Drizzle is not baselined. Run "bun run baseline" first.',
      )
      return false
    }
  }

  console.log('🔌 Applying migrations')
  await runMigrations(sql)
  console.log('✅ Migrations applied')
  return true
}

async function main() {
  const sql = createSqlClient()
  if (!sql) return

  try {
    const ok = await applyMigrations(sql)
    if (!ok) process.exitCode = 1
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

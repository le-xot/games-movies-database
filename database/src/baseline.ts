import { readMigrationFiles } from 'drizzle-orm/migrator'
import { createSqlClient, MIGRATIONS_FOLDER } from './lib/connection'

const MIGRATIONS_SCHEMA = 'drizzle'
const MIGRATIONS_TABLE = '__drizzle_migrations'

async function main() {
  const sql = createSqlClient()
  if (!sql) return

  try {
    const [prismaRow] = await sql<{ table: string | null }[]>`
      select to_regclass('public._prisma_migrations') as table
    `
    if (!prismaRow?.table) {
      console.error('_prisma_migrations not found, refusing to baseline')
      process.exitCode = 1
      return
    }

    await sql.unsafe(`create schema if not exists "${MIGRATIONS_SCHEMA}"`)
    await sql.unsafe(
      `create table if not exists "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}" ` +
        `(id serial primary key, hash text not null, created_at bigint)`,
    )

    const [existingRow] = await sql.unsafe<{ count: number }[]>(
      `select count(*)::int as count from "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}"`,
    )
    if ((existingRow?.count ?? 0) > 0) {
      console.log('Drizzle migrations table is not empty, nothing to baseline')
      return
    }

    const [first] = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER })
    if (!first) {
      console.error('No migration files found')
      process.exitCode = 1
      return
    }

    await sql.unsafe(
      `insert into "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}" ("hash", "created_at") values ($1, $2)`,
      [first.hash, first.folderMillis],
    )
    console.log(`✅ Baselined ${first.hash} with created_at=${first.folderMillis}`)
  } catch (error) {
    console.error('❌ Baseline failed:', error)
    process.exitCode = 1
  } finally {
    await sql.close()
  }
}

await main()

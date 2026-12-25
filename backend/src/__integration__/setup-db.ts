import process from 'node:process'
import { runMigrations } from '@gmdb/database/migrations'
import { SQL } from 'bun'
import { assertTestDatabase } from './helpers/db'

const url = process.env.TEST_DATASOURCE_URL
if (process.env.RUN_DB_TESTS !== '1' || !url) {
  console.error('RUN_DB_TESTS=1 and TEST_DATASOURCE_URL are required')
  process.exit(1)
}
assertTestDatabase(url)

const target = new URL(url)
const dbName = target.pathname.slice(1)
const adminUrl = new URL(url)
adminUrl.pathname = '/postgres'
adminUrl.search = ''

const admin = new SQL(adminUrl.toString())
try {
  if (process.argv.includes('--reset')) {
    await admin.unsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`)
    console.log(`♻️  Recreating test database: ${dbName}`)
  }
  const exists = await admin`select 1 from pg_database where datname = ${dbName}`
  if (exists.length === 0) {
    await admin.unsafe(`CREATE DATABASE "${dbName}"`)
  }
} finally {
  await admin.close()
}

const sql = new SQL(url)
try {
  await runMigrations(sql)
} finally {
  await sql.close()
}
console.log(`✅ test database ready: ${dbName}`)

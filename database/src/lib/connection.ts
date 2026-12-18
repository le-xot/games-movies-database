import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { SQL } from 'bun'

export const MIGRATIONS_FOLDER =
  process.env.MIGRATIONS_DIR || fileURLToPath(new URL('../../migrations', import.meta.url))

export function createSqlClient(): SQL | null {
  const connectionString = process.env.DATASOURCE_URL

  if (!connectionString) {
    console.error('DATASOURCE_URL is not set')
    process.exitCode = 1
    return null
  }

  return new SQL(connectionString)
}

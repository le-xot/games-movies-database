import { afterAll, beforeEach } from 'bun:test'
import {
  createTestDb,
  createTestSql,
  integrationDescribe,
  integrationEnabled,
  truncateAll,
} from './db'
import type { TestDb } from './fixtures'
import type { SQL } from 'bun'

export interface IntegrationContext {
  sql: SQL
  db: TestDb
}

/**
 * Общий каркас интеграционного suite: гейт RUN_DB_TESTS, пул, truncate перед каждым тестом,
 * закрытие пула в afterAll. В Bun 1.4.0 describe.skip всё равно вызывает callback,
 * поэтому при выключенных тестах выходим до создания пула.
 */
export function setupIntegrationSuite(
  name: string,
  define: (context: IntegrationContext) => void,
): void {
  integrationDescribe(name, () => {
    if (!integrationEnabled) return
    const sql = createTestSql()
    const db = createTestDb(sql)

    beforeEach(async () => {
      await truncateAll(sql)
    })

    afterAll(async () => {
      await sql.close()
    })

    define({ sql, db })
  })
}

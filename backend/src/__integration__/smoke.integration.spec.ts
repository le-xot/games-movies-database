import { afterAll, beforeAll, expect, it } from 'bun:test'
import {
  createTestSql,
  integrationDescribe,
  integrationEnabled,
  TABLE_NAMES,
  truncateAll,
} from './helpers/db'

integrationDescribe('integration harness', () => {
  if (!integrationEnabled) return
  const sql = createTestSql()

  beforeAll(async () => {
    await sql`select 1`
  })

  afterAll(async () => {
    await sql.close()
  })

  it('has all schema tables after migrations', async () => {
    const rows = await sql<{ tablename: string }[]>`
      select tablename from pg_tables where schemaname = 'public' order by tablename
    `
    const names = rows.map((row) => row.tablename)
    expect(names).toEqual(TABLE_NAMES)
    await truncateAll(sql)
  })
})

import { describe, expect, it } from 'bun:test'
import { records, users } from '@gmdb/database/schema'
import { PgDialect } from 'drizzle-orm/pg-core'
import { ciContains, ciEquals, ciOrder, escapeLikePattern } from '../collation'

const dialect = new PgDialect()

describe('collation helpers', () => {
  it('escapes LIKE metacharacters without touching plain text', () => {
    expect(escapeLikePattern('plain text')).toBe('plain text')
    expect(escapeLikePattern('100%_a\\b')).toBe('100\\%\\_a\\\\b')
  })

  it('builds pg_c_utf8 case-insensitive equality SQL', () => {
    const query = dialect.sqlToQuery(ciEquals(users.login, 'Алексей'))
    expect(query.sql).toBe(
      'lower("users"."login" COLLATE "pg_c_utf8") = lower($1 COLLATE "pg_c_utf8")',
    )
    expect(query.params).toEqual(['Алексей'])
  })

  it('builds escaped pg_c_utf8 substring ILIKE SQL', () => {
    const query = dialect.sqlToQuery(ciContains(records.title, '100%_\\'))
    expect(query.sql).toBe('"records"."title" COLLATE "pg_c_utf8" ILIKE $1 ESCAPE \'\\\'')
    expect(query.params).toEqual(['%100\\%\\_\\\\%'])
  })

  it('builds pg_c_utf8 ORDER BY SQL for asc and desc', () => {
    expect(dialect.sqlToQuery(ciOrder(records.title)).sql).toBe(
      'lower("records"."title" COLLATE "pg_c_utf8") ASC',
    )
    expect(dialect.sqlToQuery(ciOrder(records.title, 'asc')).sql).toBe(
      'lower("records"."title" COLLATE "pg_c_utf8") ASC',
    )
    expect(dialect.sqlToQuery(ciOrder(records.title, 'desc')).sql).toBe(
      'lower("records"."title" COLLATE "pg_c_utf8") DESC',
    )
  })
})

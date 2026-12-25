import { sql, type AnyColumn, type SQL } from 'drizzle-orm'

export function escapeLikePattern(pattern: string): string {
  return pattern.replace(/[\\%_]/g, '\\$&')
}

export function ciEquals(column: AnyColumn, value: string): SQL {
  return sql`lower(${column} COLLATE "pg_c_utf8") = lower(${value} COLLATE "pg_c_utf8")`
}

export function ciContains(column: AnyColumn, needle: string): SQL {
  const escaped = escapeLikePattern(needle)
  return sql`${column} COLLATE "pg_c_utf8" ILIKE ${`%${escaped}%`} ESCAPE '\\'`
}

export function ciOrder(column: AnyColumn, direction: 'asc' | 'desc' = 'asc'): SQL {
  return direction === 'desc'
    ? sql`lower(${column} COLLATE "pg_c_utf8") DESC`
    : sql`lower(${column} COLLATE "pg_c_utf8") ASC`
}

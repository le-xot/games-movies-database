import { describe, expect, it } from 'bun:test'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { is } from 'drizzle-orm'
import { PgTable, getTableConfig } from 'drizzle-orm/pg-core'
import * as schema from '../schema'

const DB_ROOT = resolve(import.meta.dir, '../..')
const SCHEMA_DIR = join(DB_ROOT, 'src/schema')
const MIGRATIONS_DIR = join(DB_ROOT, 'migrations')

/**
 * Исторические миграции 0000..0017 уже применены в проде и правке не подлежат.
 * Страховка от разрушительных операций действует для всех новых миграций (0018+).
 */
const LEGACY_MIGRATION_CUTOFF = 17

const ALLOW_DESTRUCTIVE_MARKER = /(?:^|\n)\s*--\s*allow-destructive-migration:\s*\S+/

async function collectFiles(dir: string, extension: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const files: string[] = []

  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(full, extension)))
    } else if (entry.name.endsWith(extension)) {
      files.push(full)
    }
  }

  return files
}

function stripTsComments(source: string): string {
  return source.replace(
    /(['"`])(?:\\.|(?!\1)[\s\S])*\1|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (match, quote: string | undefined) => (quote ? match : ''),
  )
}

/**
 * Проверяет SQL-миграцию построчно по каждому стейтменту.
 * Комментарий `-- allow-destructive-migration: <причина>` разрешает только
 * непосредственно следующий стейтмент, а не весь файл.
 */
export function findDestructiveStatements(sql: string): string[] {
  const issues: string[] = []

  for (const rawStmt of sql.split(';')) {
    const withoutBlockComments = rawStmt.replace(/\/\*[\s\S]*?\*\//g, '')
    const cleaned = withoutBlockComments.replace(/--[^\n]*/g, '').trim()
    if (!cleaned) continue
    if (ALLOW_DESTRUCTIVE_MARKER.test(withoutBlockComments)) continue

    const reasons: string[] = []
    if (/\bDROP\s+TABLE\b/i.test(cleaned)) reasons.push('DROP TABLE')
    if (/\bDROP\s+COLUMN\b/i.test(cleaned)) reasons.push('DROP COLUMN')
    if (/\bDROP\s+INDEX\b/i.test(cleaned)) reasons.push('DROP INDEX')
    if (/\bDROP\s+CONSTRAINT\b/i.test(cleaned)) reasons.push('DROP CONSTRAINT')
    if (/\bDROP\s+TYPE\b/i.test(cleaned)) reasons.push('DROP TYPE')
    if (/\bDROP\s+SCHEMA\b/i.test(cleaned)) reasons.push('DROP SCHEMA')
    if (/\bTRUNCATE\b/i.test(cleaned)) reasons.push('TRUNCATE')
    if (/\bRENAME\s+(?:COLUMN|TO)\b/i.test(cleaned)) reasons.push('RENAME COLUMN/TO')
    if (/\bALTER\s+TYPE\b[\s\S]*\bRENAME\s+VALUE\b/i.test(cleaned)) {
      reasons.push('ALTER TYPE RENAME VALUE')
    }
    if (
      /\bADD\s+COLUMN\b/i.test(cleaned) &&
      /\bNOT\s+NULL\b/i.test(cleaned) &&
      !/\bDEFAULT\b/i.test(cleaned)
    ) {
      reasons.push('ADD COLUMN ... NOT NULL без DEFAULT')
    }
    if (/\bALTER\s+COLUMN\b[\s\S]*\bSET\s+NOT\s+NULL\b/i.test(cleaned)) {
      reasons.push('ALTER COLUMN SET NOT NULL')
    }
    if (/\bALTER\s+COLUMN\b[\s\S]*\b(?:SET\s+DATA\s+)?TYPE\b/i.test(cleaned)) {
      reasons.push('ALTER COLUMN TYPE')
    }
    if (/\bDELETE\s+FROM\b/i.test(cleaned)) {
      reasons.push('DELETE FROM')
    }

    if (reasons.length > 0) {
      issues.push(reasons.join(', '))
    }
  }

  return issues
}

describe('архитектура database', () => {
  it('не использует .unique() и unique() constraint в schema — только uniqueIndex()', async () => {
    const files = await collectFiles(SCHEMA_DIR, '.ts')
    const offenders: string[] = []

    for (const file of files) {
      const code = stripTsComments(await readFile(file, 'utf8'))
      if (/\bunique\s*\(/.test(code)) {
        offenders.push(
          `${relative(DB_ROOT, file)}: замени .unique()/unique() на uniqueIndex() в 3-м аргументе pgTable`,
        )
      }
    }

    expect(offenders.sort()).toEqual([])
  })

  it('не использует штатные json()/jsonb() из drizzle-orm/pg-core — только bunJsonb()', async () => {
    const files = await collectFiles(SCHEMA_DIR, '.ts')
    const offenders: string[] = []

    for (const file of files) {
      if (file.endsWith('/jsonb.ts')) continue
      const code = stripTsComments(await readFile(file, 'utf8'))
      if (/\bjsonb?\s*\(/.test(code)) {
        offenders.push(
          `${relative(DB_ROOT, file)}: замени json()/jsonb() на bunJsonb() из ./jsonb, чтобы избежать двойной сериализации Bun.SQL`,
        )
      }
    }

    expect(offenders.sort()).toEqual([])
  })

  it('не содержит @ts-ignore, @ts-expect-error, @ts-nocheck и eslint/oxlint-disable в прод-коде', async () => {
    const files = await collectFiles(join(DB_ROOT, 'src'), '.ts')
    const offenders: string[] = []
    const suppressionPattern =
      /@(?:ts-ignore|ts-expect-error|ts-nocheck)\b|\b(?:eslint|oxlint)-disable\b/

    for (const file of files) {
      const rel = relative(DB_ROOT, file)
      if (rel.endsWith('.spec.ts') || rel.endsWith('.check.ts') || rel.includes('__tests__/')) {
        continue
      }

      const text = await readFile(file, 'utf8')
      if (suppressionPattern.test(text)) {
        offenders.push(`${rel}: убери подавление и исправь тип или правило по первопричине`)
      }
    }

    expect(offenders.sort()).toEqual([])
  })

  it('требует явного обоснования для разрушительных операций в новых миграциях', async () => {
    const files = (await readdir(MIGRATIONS_DIR)).filter((name) => name.endsWith('.sql')).sort()
    const offenders: string[] = []

    for (const name of files) {
      const prefix = Number.parseInt(name.split('_', 1)[0] ?? '', 10)
      if (!Number.isFinite(prefix) || prefix <= LEGACY_MIGRATION_CUTOFF) continue

      const sql = await readFile(join(MIGRATIONS_DIR, name), 'utf8')
      const reasons = findDestructiveStatements(sql)

      if (reasons.length > 0) {
        offenders.push(
          `${name}: обнаружено [${reasons.join('; ')}] — добавь безопасный DEFAULT или комментарий \`-- allow-destructive-migration: <причина>\` перед конкретным стейтментом`,
        )
      }
    }

    expect(offenders).toEqual([])
  })

  it('findDestructiveStatements игнорирует комментарии, ловит CTE DELETE и запрещает маркер внутри /* */', () => {
    expect(
      findDestructiveStatements('-- DROP TABLE old_table;\nCREATE INDEX idx_a ON t (a);'),
    ).toEqual([])

    expect(
      findDestructiveStatements(`
        ALTER TABLE "User" RENAME COLUMN "a" TO "b";
        ALTER TABLE "User" ALTER COLUMN "c" SET NOT NULL;
        ALTER TABLE "User" ALTER COLUMN "d" SET DATA TYPE text;
        DROP INDEX "idx_old";
        WITH doomed AS (SELECT id FROM "User") DELETE FROM "User" WHERE id IN (SELECT id FROM doomed);
      `),
    ).toEqual([
      'RENAME COLUMN/TO',
      'ALTER COLUMN SET NOT NULL',
      'ALTER COLUMN TYPE',
      'DROP INDEX',
      'DELETE FROM',
    ])

    expect(
      findDestructiveStatements(`
        -- allow-destructive-migration: cleanup unused legacy table
        DROP TABLE "legacy";
        DROP COLUMN "still_caught";
      `),
    ).toEqual(['DROP COLUMN'])

    expect(
      findDestructiveStatements(`
        /*
        -- allow-destructive-migration: disguised inside block comment
        */
        DROP TABLE "still_caught";
      `),
    ).toEqual(['DROP TABLE'])
  })

  it('держит PRIMARY KEY на каждой таблице и лидирующий индекс на каждом FK', () => {
    const tables = (Object.values(schema) as unknown[]).filter((value): value is PgTable =>
      is(value, PgTable),
    )
    expect(tables.length).toBeGreaterThan(0)

    const missingPk: string[] = []
    const unindexedFks: string[] = []

    for (const table of tables) {
      const cfg = getTableConfig(table)
      const inlinePkCols = cfg.columns.filter((col) => col.primary).map((col) => col.name)
      const compositePkCols = cfg.primaryKeys.flatMap((pk) => pk.columns.map((col) => col.name))
      if (inlinePkCols.length === 0 && compositePkCols.length === 0) {
        missingPk.push(cfg.name)
      }

      const leadingIndexedCols = new Set<string>([
        ...inlinePkCols,
        ...cfg.primaryKeys
          .map((pk) => pk.columns[0]?.name)
          .filter((name): name is string => Boolean(name)),
        ...cfg.indexes
          .filter((idx) => idx.config.where === undefined)
          .map((idx) => {
            const first = idx.config.columns[0]
            return first && 'name' in first && typeof first.name === 'string'
              ? first.name
              : undefined
          })
          .filter((name): name is string => Boolean(name)),
      ])

      for (const fk of cfg.foreignKeys) {
        const cols = fk.reference().columns.map((col) => col.name)
        const firstCol = cols[0]
        if (!firstCol || !leadingIndexedCols.has(firstCol)) {
          unindexedFks.push(`${cfg.name}(${cols.join(', ')})`)
        }
      }
    }

    expect({ missingPk, unindexedFks }).toEqual({ missingPk: [], unindexedFks: [] })
  })
})

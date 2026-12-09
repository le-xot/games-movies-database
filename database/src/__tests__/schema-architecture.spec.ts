import { describe, expect, it } from 'bun:test'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'

const DB_ROOT = resolve(import.meta.dir, '../..')
const SCHEMA_DIR = join(DB_ROOT, 'src/schema')
const MIGRATIONS_DIR = join(DB_ROOT, 'migrations')

/**
 * Исторические миграции 0000..0017 уже применены в проде и правке не подлежат.
 * Страховка от разрушительных операций действует для всех новых миграций (0018+).
 */
const LEGACY_MIGRATION_CUTOFF = 17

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

describe('архитектура database', () => {
  it('не использует .unique() в schema — только uniqueIndex()', async () => {
    const files = await collectFiles(SCHEMA_DIR, '.ts')
    const offenders: string[] = []

    for (const file of files) {
      const text = await readFile(file, 'utf8')
      if (/\.unique\s*\(/.test(text)) {
        offenders.push(
          `${relative(DB_ROOT, file)}: замени .unique() на uniqueIndex() в 3-м аргументе pgTable`,
        )
      }
    }

    expect(offenders.sort()).toEqual([])
  })

  it('не содержит подавлений компилятора и линтера в прод-коде', async () => {
    const files = await collectFiles(join(DB_ROOT, 'src'), '.ts')
    const offenders: string[] = []
    const suppressionPattern = /@(?:ts-ignore|ts-expect-error)\b|\b(?:eslint|oxlint)-disable\b/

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
      if (/--\s*allow-destructive-migration:\s*\S+/.test(sql)) continue

      const reasons: string[] = []
      if (/\bDROP\s+TABLE\b/i.test(sql)) reasons.push('DROP TABLE')
      if (/\bDROP\s+COLUMN\b/i.test(sql)) reasons.push('DROP COLUMN')
      if (/\bTRUNCATE\b/i.test(sql)) reasons.push('TRUNCATE')

      for (const stmt of sql.split(';')) {
        if (
          /\bADD\s+COLUMN\b/i.test(stmt) &&
          /\bNOT\s+NULL\b/i.test(stmt) &&
          !/\bDEFAULT\b/i.test(stmt)
        ) {
          reasons.push('ADD COLUMN ... NOT NULL без DEFAULT')
          break
        }
      }

      if (reasons.length > 0) {
        offenders.push(
          `${name}: обнаружено [${reasons.join(', ')}] — добавь безопасный DEFAULT или комментарий \`-- allow-destructive-migration: <причина>\``,
        )
      }
    }

    expect(offenders).toEqual([])
  })
})

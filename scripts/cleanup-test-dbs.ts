import { resolve } from 'node:path'
import process from 'node:process'
import { SQL } from 'bun'
import {
  DEFAULT_LOCAL_TEST_DB_URL,
  findOrphanTestDbs,
  parseWorktreeListPorcelain,
  withDatabaseName,
  WORKTREE_DB_PATTERN,
} from './worktree-env'

const ROOT_DIR = resolve(import.meta.dir, '..')

function parseCliArgs(argv: readonly string[]): { dryRun: boolean; url: string } {
  let dryRun = false
  let url = process.env.TEST_DATASOURCE_URL?.trim() || DEFAULT_LOCAL_TEST_DB_URL

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--dry-run') {
      dryRun = true
    } else if (arg === '--url') {
      const value = argv[i + 1]
      if (!value || value.startsWith('-')) {
        throw new Error('Option --url requires a Postgres DSN')
      }
      url = value
      i++
    } else if (arg?.startsWith('--url=')) {
      const value = arg.slice('--url='.length)
      if (!value) throw new Error('Option --url requires a Postgres DSN')
      url = value
    } else {
      throw new Error(`Unknown option: ${arg}`)
    }
  }

  return { dryRun, url }
}

async function main(): Promise<void> {
  let options: { dryRun: boolean; url: string }
  try {
    options = parseCliArgs(process.argv.slice(2))
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 2
    return
  }

  const wtRes = Bun.spawnSync(['git', 'worktree', 'list', '--porcelain'], {
    cwd: ROOT_DIR,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  if (wtRes.exitCode !== 0) {
    process.stderr.write(`Failed to list git worktrees: ${wtRes.stderr.toString('utf8').trim()}\n`)
    process.exitCode = 1
    return
  }

  const activeWorktrees = parseWorktreeListPorcelain(wtRes.stdout.toString('utf8'))
  const adminUrl = withDatabaseName(options.url, 'postgres')
  const admin = new SQL(adminUrl)

  try {
    const rows = (await admin`select datname from pg_database where datistemplate = false`) as {
      datname: string
    }[]
    const activeRows =
      (await admin`select distinct datname from pg_stat_activity where datname is not null`) as {
        datname: string
      }[]
    const activeDbs = new Set(activeRows.map((row) => row.datname))
    const existingDbs = rows.map((row) => row.datname)
    const orphans = findOrphanTestDbs(existingDbs, activeWorktrees)

    if (orphans.length === 0) {
      process.stdout.write('No orphan worktree test databases found.\n')
      return
    }

    for (const dbName of orphans) {
      if (!WORKTREE_DB_PATTERN.test(dbName)) continue
      if (activeDbs.has(dbName)) {
        process.stdout.write(`Skipping database with active connections: ${dbName}\n`)
        continue
      }
      if (options.dryRun) {
        process.stdout.write(`[dry-run] would drop ${dbName}\n`)
      } else {
        try {
          await admin.unsafe(`DROP DATABASE IF EXISTS "${dbName}"`)
          process.stdout.write(`Dropped orphan test database: ${dbName}\n`)
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          process.stderr.write(`Skipped ${dbName}: ${message}\n`)
        }
      }
    }
  } finally {
    await admin.close()
  }
}

if (import.meta.main) {
  await main()
}

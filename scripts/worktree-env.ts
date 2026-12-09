import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import process from 'node:process'

export const DEFAULT_LOCAL_TEST_DB_URL = 'postgresql://le_xot:abc@127.0.0.1:5432/lists_test'
export const WORKTREE_DB_PATTERN = /^lists_[0-9a-f]{8}_test$/

export function worktreeHash(worktreePath: string): string {
  return createHash('sha256').update(resolve(worktreePath)).digest('hex').slice(0, 8)
}

export function buildWorktreeDbName(worktreePath: string, linkedWorktree: boolean): string {
  return linkedWorktree ? `lists_${worktreeHash(worktreePath)}_test` : 'lists_test'
}

export function withDatabaseName(baseUrl: string, dbName: string): string {
  const url = new URL(baseUrl)
  url.pathname = `/${dbName}`
  return url.toString()
}

export function isLinkedWorktree(cwd: string): boolean {
  const res = Bun.spawnSync(['git', 'rev-parse', '--git-dir', '--git-common-dir'], {
    cwd,
    stdout: 'pipe',
    stderr: 'ignore',
  })
  if (res.exitCode !== 0) return false
  const lines = res.stdout
    .toString('utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.length < 2) return false
  return resolve(cwd, lines[0]!) !== resolve(cwd, lines[1]!)
}

export function parseWorktreeListPorcelain(output: string): string[] {
  const paths: string[] = []
  for (const rawLine of output.split('\n')) {
    const line = rawLine.trim()
    if (line.startsWith('worktree ')) {
      const path = line.slice('worktree '.length).trim()
      if (path) paths.push(resolve(path))
    }
  }
  return paths
}

export function findOrphanTestDbs(
  existingDbs: readonly string[],
  activeWorktreePaths: readonly string[],
): string[] {
  const activeDbNames = new Set(activeWorktreePaths.map((p) => buildWorktreeDbName(p, true)))
  return existingDbs.filter((db) => WORKTREE_DB_PATTERN.test(db) && !activeDbNames.has(db)).sort()
}

export function resolveTestDatasourceUrl(options?: {
  cwd?: string
  env?: Record<string, string | undefined>
  baseUrl?: string
  linkedWorktree?: boolean
}): { url: string; dbName: string; isolated: boolean } {
  const cwd = options?.cwd ?? process.cwd()
  const env = options?.env ?? process.env
  const explicit = env.TEST_DATASOURCE_URL?.trim()

  if (explicit) {
    const dbName = new URL(explicit).pathname.replace(/^\//, '')
    return { url: explicit, dbName, isolated: false }
  }

  const linked = options?.linkedWorktree ?? isLinkedWorktree(cwd)
  const dbName = buildWorktreeDbName(cwd, linked)
  const url = withDatabaseName(options?.baseUrl ?? DEFAULT_LOCAL_TEST_DB_URL, dbName)
  return { url, dbName, isolated: linked }
}

function main(): void {
  const args = process.argv.slice(2)
  const resolved = resolveTestDatasourceUrl()

  if (args[0] === '--print-url') {
    process.stdout.write(`${resolved.url}\n`)
    return
  }

  if (args[0] === '--run') {
    const cmd = args.slice(1)
    if (cmd.length === 0) {
      process.stderr.write('Usage: bun scripts/worktree-env.ts --run <command...>\n')
      process.exitCode = 2
      return
    }

    const res = Bun.spawnSync(cmd, {
      cwd: process.cwd(),
      stdin: 'inherit',
      stdout: 'inherit',
      stderr: 'inherit',
      env: {
        ...process.env,
        RUN_DB_TESTS: '1',
        TEST_DATASOURCE_URL: resolved.url,
      },
    })
    process.exitCode = res.exitCode ?? 1
    return
  }

  process.stderr.write('Usage: bun scripts/worktree-env.ts [--print-url | --run <command...>]\n')
  process.exitCode = 2
}

if (import.meta.main) {
  main()
}

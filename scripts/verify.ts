import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'

export interface VerifyOptions {
  affected: boolean
  json: boolean
  base?: string
  help: boolean
}

export interface DetectedTargets {
  infra: boolean
  migrations: boolean
  backend: boolean
  frontend: boolean
  scripts: boolean
  typecheck_frontend: boolean
  docs: boolean
  docsApi: boolean
  lintConfig: boolean
}

export interface CheckSpec {
  name: string
  command: string[]
  cwd?: string
  hint: string
  kind?: 'command' | 'db-drift'
}

export interface CheckResult {
  name: string
  ok: boolean
  durationMs: number
  command: string
  summary: string
  hint?: string
}

export interface VerifyReport {
  ok: boolean
  mode: 'full' | 'affected'
  base: string | null
  changedFiles: string[]
  targets: DetectedTargets
  totalDurationMs: number
  checks: CheckResult[]
}

export interface SpawnResult {
  exitCode: number
  stdout: string
  stderr: string
}

export type CommandRunner = (
  command: string[],
  options: { cwd: string; env?: Record<string, string | undefined>; timeout?: number },
) => SpawnResult

const ROOT_DIR = resolve(import.meta.dir, '..')

const USAGE = `Usage: bun run verify [options]

Options:
  --affected        Run checks only for changed/untracked files since base branch
  --base <ref>      Git ref to diff against in --affected mode (default: origin/master or master)
  --json            Print machine-readable JSON report to stdout
  -h, --help        Show this help message
`

export function parseArgs(argv: readonly string[]): VerifyOptions {
  const options: VerifyOptions = {
    affected: false,
    json: false,
    help: false,
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--affected') {
      options.affected = true
    } else if (arg === '--json') {
      options.json = true
    } else if (arg === '-h' || arg === '--help') {
      options.help = true
    } else if (arg === '--base') {
      const value = argv[i + 1]
      if (!value || value.startsWith('-')) {
        throw new Error('Option --base requires a git ref argument')
      }
      options.base = value
      i++
    } else if (arg?.startsWith('--base=')) {
      const value = arg.slice('--base='.length)
      if (!value || value.startsWith('-')) {
        throw new Error('Option --base requires a git ref argument')
      }
      options.base = value
    } else {
      throw new Error(`Unknown option: ${arg}`)
    }
  }

  return options
}

export function parseDetectOutputs(
  stdout: string,
  changedFiles: readonly string[],
): DetectedTargets {
  const map = new Map<string, boolean>()
  for (const line of stdout.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const eqIdx = trimmed.indexOf('=')
    if (eqIdx === -1) continue
    map.set(trimmed.slice(0, eqIdx), trimmed.slice(eqIdx + 1) === 'true')
  }

  const docs = changedFiles.some(
    (file) =>
      file === 'AGENTS.md' ||
      file.endsWith('/AGENTS.md') ||
      file.startsWith('docs/') ||
      file.startsWith('.agents/skills/') ||
      file.startsWith('README'),
  )
  const docsApi = changedFiles.includes('docs/api.md')
  const lintConfig = changedFiles.some(
    (file) =>
      file === '.oxlintrc.json' ||
      file === '.oxfmtrc.json' ||
      file === '.editorconfig' ||
      file.startsWith('.githooks/'),
  )

  return {
    infra: map.get('infra') ?? false,
    migrations: map.get('migrations') ?? false,
    backend: map.get('backend') ?? false,
    frontend: map.get('frontend') ?? false,
    scripts: map.get('scripts') ?? false,
    typecheck_frontend: map.get('typecheck_frontend') ?? false,
    docs,
    docsApi,
    lintConfig,
  }
}

export function allTargets(): DetectedTargets {
  return {
    infra: true,
    migrations: true,
    backend: true,
    frontend: true,
    scripts: true,
    typecheck_frontend: true,
    docs: true,
    docsApi: true,
    lintConfig: true,
  }
}

export function parseDotEnv(content: string): Record<string, string> {
  const env: Record<string, string> = {}
  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eqIdx = line.indexOf('=')
    if (eqIdx === -1) continue
    const key = line.slice(0, eqIdx).trim()
    let value = line.slice(eqIdx + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    if (key) env[key] = value
  }
  return env
}

export function planChecks(
  targets: DetectedTargets,
  mode: 'full' | 'affected',
  hasChangedFiles = true,
): CheckSpec[] {
  if (mode === 'affected' && !hasChangedFiles) {
    return []
  }

  const full = mode === 'full'
  const checks: CheckSpec[] = []

  const needsLint =
    full ||
    targets.backend ||
    targets.frontend ||
    targets.migrations ||
    targets.scripts ||
    targets.typecheck_frontend ||
    targets.lintConfig

  if (needsLint) {
    checks.push({
      name: 'lint',
      command: ['bun', 'lint'],
      hint: 'Run `bun lint:fix` or inspect `.oxlintrc.json` rules.',
    })
  }

  checks.push({
    name: 'format',
    command: ['bun', 'format:check'],
    hint: 'Run `bun format` to auto-format files.',
  })

  if (full || targets.backend || targets.migrations) {
    checks.push({
      name: 'typecheck:backend',
      command: [
        'bun',
        'run',
        '--filter=./contract',
        '--filter=./database',
        '--filter=./backend',
        '--parallel',
        '--elide-lines=0',
        'typecheck',
      ],
      hint: 'Fix TypeScript errors in contract, database, or backend.',
    })
  }

  if (full || targets.frontend || targets.typecheck_frontend) {
    checks.push({
      name: 'typecheck:frontend',
      command: ['bun', '--filter=./frontend', 'run', 'typecheck'],
      hint: 'Fix TypeScript or Vue template errors in frontend.',
    })
  }

  if (full || targets.scripts) {
    checks.push({
      name: 'typecheck:scripts',
      command: ['bun', 'run', 'typecheck:scripts'],
      hint: 'Fix TypeScript errors in `scripts/`.',
    })
  }

  if (full || targets.backend || targets.migrations) {
    checks.push({
      name: 'test:contract',
      command: ['bun', 'run', 'test:contract'],
      hint: 'Run `cd contract && bun test` to inspect failing contract tests.',
    })
  }

  if (full || targets.migrations) {
    checks.push({
      name: 'test:database',
      command: ['bun', '--filter=./database', 'run', 'test'],
      hint: 'Fix database schema or migration architecture test failures.',
    })
  }

  if (full || targets.backend || targets.migrations) {
    checks.push({
      name: 'test:backend',
      command: ['bun', 'run', 'test:backend'],
      hint: 'Run `cd backend && bun test` to inspect failing backend tests.',
    })
  } else if (targets.docsApi) {
    checks.push({
      name: 'test:api-doc-parity',
      command: ['bun', 'test', 'backend/src/__tests__/architecture.spec.ts'],
      hint: 'Sync `docs/api.md` routes and `RATE_LIMITS` with `backend/src/gateway/`.',
    })
  }

  if (full || targets.frontend) {
    checks.push({
      name: 'test:frontend',
      command: ['bun', 'run', 'test:frontend'],
      hint: 'Run `cd frontend && bun run test` to inspect failing frontend tests.',
    })
  }

  if (
    full ||
    targets.docs ||
    targets.infra ||
    targets.migrations ||
    targets.scripts ||
    targets.backend ||
    targets.frontend
  ) {
    checks.push({
      name: 'test:doc-drift',
      command: ['bun', 'run', 'test:doc-drift'],
      hint: 'Fix broken file paths in `README.md`, `docs/`, `AGENTS.md`, or `.agents/skills/`.',
    })
  }

  if (full || targets.infra || targets.scripts) {
    checks.push({
      name: 'test:k8s',
      command: ['bun', 'run', 'test:k8s'],
      hint: 'Fix Kubernetes manifest invariants in `deploy/kubernetes/` (see `scripts/__tests__/k8s-manifests.spec.ts`).',
    })
  }

  if (full || targets.scripts) {
    checks.push({
      name: 'test:scripts',
      command: ['bun', 'run', 'test:scripts'],
      hint: 'Run `bun run test:scripts` to inspect failing script tests.',
    })
  }

  if (full || targets.migrations) {
    checks.push({
      name: 'db:drift',
      command: ['drizzle-kit', 'generate', '--name', 'verify-drift-check'],
      cwd: resolve(ROOT_DIR, 'database'),
      hint: 'Schema differs from migrations. Run `bun db:generate` and commit the new migration.',
      kind: 'db-drift',
    })
  }

  return checks
}

function defaultRunner(
  command: string[],
  options: { cwd: string; env?: Record<string, string | undefined>; timeout?: number },
): SpawnResult {
  const res = Bun.spawnSync(command, {
    cwd: options.cwd,
    env: options.env,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    ...(options.timeout ? { timeout: options.timeout } : {}),
  })
  return {
    exitCode: res.exitCode ?? 1,
    stdout: res.stdout.toString('utf8'),
    stderr: res.stderr.toString('utf8'),
  }
}

function summarizeOutput(stdout: string, stderr: string, ok: boolean): string {
  const combined = `${stdout}\n${stderr}`.trim()
  if (!combined) return ok ? 'ok' : 'failed with no output'
  const lines = combined
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  if (ok) {
    return lines[lines.length - 1] ?? 'ok'
  }
  return lines.slice(-6).join(' | ').slice(0, 400)
}

export function verifyGitRef(ref: string, cwd: string): boolean {
  const res = Bun.spawnSync(['git', 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`], {
    cwd,
    stdout: 'ignore',
    stderr: 'ignore',
  })
  return res.exitCode === 0
}

export function resolveDefaultBase(cwd: string): string | null {
  for (const candidate of ['origin/master', 'master']) {
    if (verifyGitRef(candidate, cwd)) return candidate
  }
  return null
}

export function getChangedFiles(
  base: string,
  cwd: string,
): { ok: boolean; files: string[]; error?: string } {
  const gitPrefix = ['git', '-c', 'core.quotePath=false']
  const diffRes = Bun.spawnSync(
    [...gitPrefix, 'diff', '--no-renames', '--name-only', `${base}...HEAD`],
    {
      cwd,
      stdout: 'pipe',
      stderr: 'pipe',
    },
  )

  if (diffRes.exitCode !== 0) {
    return {
      ok: false,
      files: [],
      error: diffRes.stderr.toString('utf8').trim() || `git diff ${base}...HEAD failed`,
    }
  }

  const stagedRes = Bun.spawnSync(
    [...gitPrefix, 'diff', '--no-renames', '--name-only', '--cached'],
    {
      cwd,
      stdout: 'pipe',
      stderr: 'pipe',
    },
  )
  const unstagedRes = Bun.spawnSync([...gitPrefix, 'diff', '--no-renames', '--name-only'], {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const untrackedRes = Bun.spawnSync([...gitPrefix, 'ls-files', '--others', '--exclude-standard'], {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
  })

  const files = new Set<string>()
  for (const res of [diffRes, stagedRes, unstagedRes, untrackedRes]) {
    if (res.exitCode !== 0) continue
    for (const line of res.stdout.toString('utf8').split('\n')) {
      const trimmed = line.trim()
      if (trimmed) files.add(trimmed)
    }
  }
  return { ok: true, files: [...files].sort() }
}

export function classifyChangedFiles(
  changedFiles: readonly string[],
  cwd: string,
): DetectedTargets {
  const res = Bun.spawnSync(['bash', 'scripts/detect-changes.sh'], {
    cwd,
    stdin: new TextEncoder().encode(`${changedFiles.join('\n')}\n`),
    stdout: 'pipe',
    stderr: 'pipe',
  })

  if (res.exitCode !== 0) {
    return allTargets()
  }

  return parseDetectOutputs(res.stdout.toString('utf8'), changedFiles)
}

function loadBackendFallbackEnv(cwd: string): Record<string, string> {
  const envFile = resolve(cwd, 'backend/.env')
  if (existsSync(envFile)) return {}
  const exampleFile = resolve(cwd, 'backend/.env.example')
  if (!existsSync(exampleFile)) return {}

  const parsed = parseDotEnv(readFileSync(exampleFile, 'utf8'))
  const fallback: Record<string, string> = {}
  for (const [key, value] of Object.entries(parsed)) {
    if (process.env[key] === undefined) {
      fallback[key] = value
    }
  }
  return fallback
}

function listFilesRecursive(dir: string): Set<string> {
  const files = new Set<string>()
  if (!existsSync(dir)) return files
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name)
    if (entry.isDirectory()) {
      for (const nested of listFilesRecursive(full)) files.add(nested)
    } else {
      files.add(full)
    }
  }
  return files
}

export interface DbDriftOptions {
  rootDir: string
  migrationsDir?: string
  schemaPath?: string
  drizzleBin?: string
  runner?: CommandRunner
}

export function runDbDriftCheck(spec: CheckSpec, options: DbDriftOptions): CheckResult {
  const start = performance.now()
  const { rootDir } = options
  const migrationsDir = options.migrationsDir ?? resolve(rootDir, 'database/migrations')
  const schemaPath = options.schemaPath ?? resolve(rootDir, 'database/src/schema/index.ts')
  const localDrizzleBin = resolve(rootDir, 'node_modules/.bin/drizzle-kit')
  const drizzleBin = options.drizzleBin ?? (existsSync(localDrizzleBin) ? localDrizzleBin : '')
  const runner = options.runner ?? defaultRunner

  if (!drizzleBin) {
    return {
      name: spec.name,
      ok: false,
      durationMs: Math.round(performance.now() - start),
      command: spec.command.join(' '),
      summary: 'Local drizzle-kit binary not found in node_modules/.bin/drizzle-kit',
      hint: 'Run `bun install` first so workspace-pinned drizzle-kit is installed.',
    }
  }

  const tempDir = mkdtempSync(join(tmpdir(), 'gmd-db-drift-'))
  try {
    const tempMigrationsDir = join(tempDir, 'migrations')
    cpSync(migrationsDir, tempMigrationsDir, { recursive: true })

    const tempConfigPath = join(tempDir, 'drizzle.drift.config.ts')
    writeFileSync(
      tempConfigPath,
      [
        'export default {',
        "  dialect: 'postgresql',",
        `  schema: ${JSON.stringify(schemaPath)},`,
        "  out: './migrations',",
        "  dbCredentials: { url: 'postgresql://user:password@localhost:5432/db' },",
        '}',
        '',
      ].join('\n'),
      'utf8',
    )

    const journalPath = join(tempMigrationsDir, 'meta/_journal.json')
    const beforeFiles = listFilesRecursive(tempMigrationsDir)
    const beforeJournal = existsSync(journalPath) ? readFileSync(journalPath, 'utf8') : null

    const cmd = [drizzleBin, 'generate', '--config', tempConfigPath, '--name', 'verify-drift-check']
    const res = runner(cmd, {
      cwd: tempDir,
      env: {
        ...process.env,
        DATASOURCE_URL: 'postgresql://user:password@localhost:5432/db',
      },
      timeout: 30_000,
    })

    const afterFiles = listFilesRecursive(tempMigrationsDir)
    const createdFiles = [...afterFiles].filter((file) => !beforeFiles.has(file))
    const afterJournal = existsSync(journalPath) ? readFileSync(journalPath, 'utf8') : null
    const journalChanged = beforeJournal !== null && afterJournal !== beforeJournal

    const durationMs = Math.round(performance.now() - start)
    const hasDrift = createdFiles.length > 0 || journalChanged
    // drizzle-kit 0.31.x может выйти с кодом 0 после ENOENT, не создав файлов —
    // требуем явное подтверждение "No schema changes" в stdout.
    const toolFailed = res.exitCode !== 0 || (!hasDrift && !/No schema changes/i.test(res.stdout))
    const ok = !toolFailed && !hasDrift

    const summary = toolFailed
      ? summarizeOutput(res.stdout, res.stderr, false)
      : hasDrift
        ? `Detected schema drift (${createdFiles.length} pending migration file(s))`
        : summarizeOutput(res.stdout, res.stderr, true)

    const hint = toolFailed
      ? 'drizzle-kit failed — inspect stderr and verify database/src/schema compiles cleanly.'
      : spec.hint

    return {
      name: spec.name,
      ok,
      durationMs,
      command: cmd.join(' '),
      summary,
      ...(ok ? {} : { hint }),
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
}

function runCheck(spec: CheckSpec, rootDir: string): CheckResult {
  if (spec.kind === 'db-drift') {
    return runDbDriftCheck(spec, { rootDir })
  }

  const start = performance.now()
  const extraEnv =
    spec.name === 'test:backend' || spec.name === 'test:api-doc-parity'
      ? loadBackendFallbackEnv(rootDir)
      : {}

  const res = defaultRunner(spec.command, {
    cwd: spec.cwd ?? rootDir,
    env: {
      ...process.env,
      ...extraEnv,
    },
  })

  const durationMs = Math.round(performance.now() - start)
  const ok = res.exitCode === 0

  return {
    name: spec.name,
    ok,
    durationMs,
    command: spec.command.join(' '),
    summary: summarizeOutput(res.stdout, res.stderr, ok),
    ...(ok ? {} : { hint: spec.hint }),
  }
}

export function formatHuman(report: VerifyReport): string {
  const lines: string[] = []
  const header =
    report.mode === 'affected'
      ? `verify (${report.mode}, base=${report.base ?? 'none'}, files=${report.changedFiles.length})`
      : `verify (${report.mode})`
  lines.push(header)

  if (report.checks.length === 0) {
    lines.push('  no affected checks to run')
  } else {
    for (const check of report.checks) {
      const icon = check.ok ? 'PASS' : 'FAIL'
      lines.push(`  [${icon}] ${check.name} (${check.durationMs}ms)`)
      if (!check.ok) {
        lines.push(`         ${check.summary}`)
        if (check.hint) lines.push(`         hint: ${check.hint}`)
      }
    }
  }

  lines.push(`Result: ${report.ok ? 'OK' : 'FAILED'} in ${report.totalDurationMs}ms`)
  return `${lines.join('\n')}\n`
}

function main(): void {
  let options: VerifyOptions
  try {
    options = parseArgs(process.argv.slice(2))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    process.stderr.write(`${message}\n\n${USAGE}`)
    process.exitCode = 2
    return
  }

  if (options.help) {
    process.stdout.write(USAGE)
    return
  }

  const totalStart = performance.now()
  let mode: 'full' | 'affected' = options.affected ? 'affected' : 'full'
  let base: string | null = null
  let changedFiles: string[] = []
  let targets: DetectedTargets

  if (mode === 'affected') {
    if (options.base) {
      if (!verifyGitRef(options.base, ROOT_DIR)) {
        process.stderr.write(`Invalid --base git ref: ${options.base}\n`)
        process.exitCode = 2
        return
      }
      base = options.base
    } else {
      base = resolveDefaultBase(ROOT_DIR)
    }

    if (base) {
      const diff = getChangedFiles(base, ROOT_DIR)
      if (!diff.ok) {
        if (!options.json) {
          process.stderr.write(
            `Warning: unable to compute diff against ${base} (${diff.error}); falling back to full verify.\n`,
          )
        }
        mode = 'full'
        base = null
        targets = allTargets()
      } else {
        changedFiles = diff.files
        targets = classifyChangedFiles(changedFiles, ROOT_DIR)
      }
    } else {
      mode = 'full'
      targets = allTargets()
    }
  } else {
    targets = allTargets()
  }

  const planned = planChecks(targets, mode, mode === 'full' || changedFiles.length > 0)
  const checks: CheckResult[] = []

  for (const spec of planned) {
    checks.push(runCheck(spec, ROOT_DIR))
  }

  const report: VerifyReport = {
    ok: checks.every((check) => check.ok),
    mode,
    base,
    changedFiles,
    targets,
    totalDurationMs: Math.round(performance.now() - totalStart),
    checks,
  }

  if (options.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  } else {
    process.stdout.write(formatHuman(report))
  }

  process.exitCode = report.ok ? 0 : 1
}

if (import.meta.main) {
  main()
}

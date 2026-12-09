import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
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
}

export interface CheckSpec {
  name: string
  command: string[]
  cwd?: string
  env?: Record<string, string>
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
      if (!value) {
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
      file.startsWith('README'),
  )

  return {
    infra: map.get('infra') ?? false,
    migrations: map.get('migrations') ?? false,
    backend: map.get('backend') ?? false,
    frontend: map.get('frontend') ?? false,
    scripts: map.get('scripts') ?? false,
    typecheck_frontend: map.get('typecheck_frontend') ?? false,
    docs,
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

  const needsCodeChecks =
    full ||
    targets.backend ||
    targets.frontend ||
    targets.migrations ||
    targets.scripts ||
    targets.typecheck_frontend

  if (needsCodeChecks) {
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
  }

  if (full || targets.frontend) {
    checks.push({
      name: 'test:frontend',
      command: ['bun', 'run', 'test:frontend'],
      hint: 'Run `cd frontend && bun run test` to inspect failing frontend tests.',
    })
  }

  if (full || targets.scripts || targets.docs || targets.backend || targets.frontend) {
    checks.push({
      name: 'test:scripts',
      command: ['bun', 'run', 'test:scripts'],
      hint: 'Run `bun run test:scripts` to inspect failing script or doc-drift tests.',
    })
  }

  if (full || targets.migrations) {
    checks.push({
      name: 'db:drift',
      command: ['bunx', 'drizzle-kit', 'generate', '--name', 'verify-drift-check'],
      cwd: resolve(ROOT_DIR, 'database'),
      hint: 'Schema differs from migrations. Run `bun db:generate` and commit the new migration.',
      kind: 'db-drift',
    })
  }

  return checks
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

function resolveDefaultBase(cwd: string): string | null {
  for (const candidate of ['origin/master', 'master', 'HEAD~1']) {
    const res = Bun.spawnSync(['git', 'rev-parse', '--verify', '--quiet', candidate], {
      cwd,
      stdout: 'ignore',
      stderr: 'ignore',
    })
    if (res.exitCode === 0) return candidate
  }
  return null
}

function getChangedFiles(base: string, cwd: string): string[] {
  const diffRes = Bun.spawnSync(['git', 'diff', '--name-only', `${base}...HEAD`], {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const stagedRes = Bun.spawnSync(['git', 'diff', '--name-only', '--cached'], {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const unstagedRes = Bun.spawnSync(['git', 'diff', '--name-only'], {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const untrackedRes = Bun.spawnSync(['git', 'ls-files', '--others', '--exclude-standard'], {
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
  return [...files].sort()
}

function classifyChangedFiles(changedFiles: readonly string[], cwd: string): DetectedTargets {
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

function runDbDriftCheck(spec: CheckSpec, rootDir: string): CheckResult {
  const start = performance.now()
  const migrationsDir = resolve(rootDir, 'database/migrations')
  const journalPath = resolve(migrationsDir, 'meta/_journal.json')
  const beforeFiles = listFilesRecursive(migrationsDir)
  const beforeJournal = existsSync(journalPath) ? readFileSync(journalPath, 'utf8') : null

  const res = Bun.spawnSync(spec.command, {
    cwd: spec.cwd ?? rootDir,
    env: {
      ...process.env,
      DATASOURCE_URL: 'postgresql://user:password@localhost:5432/db',
    },
    stdout: 'pipe',
    stderr: 'pipe',
  })

  const afterFiles = listFilesRecursive(migrationsDir)
  const createdFiles = [...afterFiles].filter((file) => !beforeFiles.has(file))
  const afterJournal = existsSync(journalPath) ? readFileSync(journalPath, 'utf8') : null
  const journalChanged = beforeJournal !== null && afterJournal !== beforeJournal

  // Keep verify idempotent: remove generated drift artifacts after inspecting them.
  for (const created of createdFiles) {
    rmSync(created, { force: true })
  }
  if (journalChanged && beforeJournal !== null) {
    writeFileSync(journalPath, beforeJournal, 'utf8')
  }

  const durationMs = Math.round(performance.now() - start)
  const stdout = res.stdout.toString('utf8')
  const stderr = res.stderr.toString('utf8')
  const hasDrift = createdFiles.length > 0 || journalChanged
  const ok = res.exitCode === 0 && !hasDrift

  const summary = hasDrift
    ? `Detected schema drift (${createdFiles.length} pending migration file(s))`
    : summarizeOutput(stdout, stderr, ok)

  return {
    name: spec.name,
    ok,
    durationMs,
    command: spec.command.join(' '),
    summary,
    ...(ok ? {} : { hint: spec.hint }),
  }
}

function runCheck(spec: CheckSpec, rootDir: string): CheckResult {
  if (spec.kind === 'db-drift') {
    return runDbDriftCheck(spec, rootDir)
  }

  const start = performance.now()
  const extraEnv = spec.name === 'test:backend' ? loadBackendFallbackEnv(rootDir) : {}

  const res = Bun.spawnSync(spec.command, {
    cwd: spec.cwd ?? rootDir,
    env: {
      ...process.env,
      ...extraEnv,
      ...spec.env,
    },
    stdout: 'pipe',
    stderr: 'pipe',
  })

  const durationMs = Math.round(performance.now() - start)
  const ok = res.exitCode === 0
  const stdout = res.stdout.toString('utf8')
  const stderr = res.stderr.toString('utf8')

  return {
    name: spec.name,
    ok,
    durationMs,
    command: spec.command.join(' '),
    summary: summarizeOutput(stdout, stderr, ok),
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
    process.exit(2)
  }

  if (options.help) {
    process.stdout.write(USAGE)
    process.exit(0)
  }

  const totalStart = performance.now()
  const mode: 'full' | 'affected' = options.affected ? 'affected' : 'full'
  let base: string | null = null
  let changedFiles: string[] = []
  let targets: DetectedTargets

  if (mode === 'affected') {
    base = options.base ?? resolveDefaultBase(ROOT_DIR)
    if (base) {
      changedFiles = getChangedFiles(base, ROOT_DIR)
      targets = classifyChangedFiles(changedFiles, ROOT_DIR)
    } else {
      targets = allTargets()
    }
  } else {
    targets = allTargets()
  }

  const planned = planChecks(targets, mode, base === null || changedFiles.length > 0)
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

  process.exit(report.ok ? 0 : 1)
}

if (import.meta.main) {
  main()
}

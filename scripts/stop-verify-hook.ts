import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'

export const MAX_STOP_RETRIES = 2

export interface StopHookInput {
  executionNum?: number
  terminationReason?: string
  error?: string
  fullyIdle?: boolean
  continuationActive?: boolean
  workspacePaths?: string[]
}

export interface StopHookOutput {
  decision?: 'continue'
  reason?: string
}

export interface VerifyJsonReport {
  ok: boolean
  checks: {
    name: string
    ok: boolean
    summary: string
    hint?: string
  }[]
}

export interface StopHookDeps {
  hasDirtyWorktree: (cwd: string) => boolean
  hasInstalledDeps: (cwd: string) => boolean
  runAffectedVerify: (cwd: string) => {
    exitCode: number
    stdout: string
    stderr: string
    timedOut?: boolean
  }
}

const DEFAULT_ROOT = resolve(import.meta.dir, '..')

export function resolveWorkspaceDir(input: StopHookInput): string {
  const candidate = input.workspacePaths?.[0]
  if (candidate && existsSync(join(candidate, 'scripts/verify.ts'))) {
    return candidate
  }
  return DEFAULT_ROOT
}

export function shouldRunStopVerify(input: StopHookInput): boolean {
  if (input.terminationReason && input.terminationReason !== 'NO_TOOL_CALL') {
    return false
  }
  if (input.fullyIdle === false) {
    return false
  }
  if ((input.executionNum ?? 0) >= MAX_STOP_RETRIES) {
    return false
  }
  return true
}

export function formatFailureReason(
  report: VerifyJsonReport | null,
  stderr: string,
  attempt: number,
): string {
  if (!report) {
    const detail = stderr.trim().slice(0, 300) || 'verify exited with non-zero status'
    return `Stop-hook verify failed (attempt ${attempt}/${MAX_STOP_RETRIES}): ${detail}. Run \`bun run verify --affected\` and fix the failure.`
  }

  const failed = report.checks.filter((check) => !check.ok)
  if (failed.length === 0) {
    return `Stop-hook verify failed (attempt ${attempt}/${MAX_STOP_RETRIES}). Run \`bun run verify --affected\` and fix the failure.`
  }

  const details = failed
    .map((check) => {
      const hint = check.hint ? ` (hint: ${check.hint})` : ''
      return `- ${check.name}: ${check.summary}${hint}`
    })
    .join('\n')

  return `bun run verify --affected failed (attempt ${attempt}/${MAX_STOP_RETRIES}). Fix these checks before finishing:\n${details}`
}

export function evaluateStopHook(input: StopHookInput, deps: StopHookDeps): StopHookOutput {
  if (!shouldRunStopVerify(input)) {
    return {}
  }

  const cwd = resolveWorkspaceDir(input)
  if (!deps.hasInstalledDeps(cwd) || !deps.hasDirtyWorktree(cwd)) {
    return {}
  }

  const res = deps.runAffectedVerify(cwd)
  if (res.timedOut) {
    return {}
  }

  let parsed: VerifyJsonReport | null = null
  try {
    parsed = JSON.parse(res.stdout) as VerifyJsonReport
  } catch {
    parsed = null
  }

  if (res.exitCode === 0 && parsed?.ok === true) {
    return {}
  }

  const attempt = (input.executionNum ?? 0) + 1
  return {
    decision: 'continue',
    reason: formatFailureReason(parsed, res.stderr, attempt),
  }
}

const defaultDeps: StopHookDeps = {
  hasInstalledDeps: (cwd) => existsSync(join(cwd, 'node_modules')),
  hasDirtyWorktree: (cwd) => {
    const res = Bun.spawnSync(['git', 'status', '--porcelain'], {
      cwd,
      stdout: 'pipe',
      stderr: 'ignore',
    })
    return res.exitCode === 0 && res.stdout.toString('utf8').trim().length > 0
  },
  runAffectedVerify: (cwd) => {
    const res = Bun.spawnSync(['bun', 'scripts/verify.ts', '--affected', '--json'], {
      cwd,
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
      timeout: 40_000,
    })
    return {
      exitCode: res.exitCode ?? 1,
      stdout: res.stdout.toString('utf8'),
      stderr: res.stderr.toString('utf8'),
      timedOut: res.exitCode === null || Boolean(res.signalCode),
    }
  },
}

function main(): void {
  let input: StopHookInput = {}
  try {
    const raw = readFileSync(0, 'utf8').trim()
    if (raw) {
      input = JSON.parse(raw) as StopHookInput
    }
  } catch {
    process.stdout.write('{}\n')
    return
  }

  const output = evaluateStopHook(input, defaultDeps)
  process.stdout.write(`${JSON.stringify(output)}\n`)
}

if (import.meta.main) {
  main()
}

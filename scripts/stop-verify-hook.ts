import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { getChangedFiles, resolveDefaultBase } from './verify'

export const MAX_STOP_RETRIES = 2

export interface StopHookInput {
  conversationId?: string
  executionNum?: number
  terminationReason?: string
  error?: string
  fullyIdle?: boolean
  continuationActive?: boolean
  workspacePaths?: string[]
  transcriptPath?: string
  cwd?: string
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
  hasRepoChanges: (cwd: string) => boolean
  hasInstalledDeps: (cwd: string) => boolean
  readTranscript: (transcriptPath: string) => string | null
  runAffectedVerify: (cwd: string) => {
    exitCode: number
    stdout: string
    stderr: string
    timedOut?: boolean
  }
}

interface TranscriptRow {
  type?: string
  content?: string
}

const DEFAULT_ROOT = resolve(import.meta.dir, '..')

const T3_CHILD_PREFIX = String.raw`(?:\[T3 Code:\s+the agent in T3 thread[^\n]*\]\s*)?`

const DELEGATED_CHILD_PATTERNS: readonly RegExp[] = [
  /^\[T3 Code:\s+the agent in T3 thread\b/i,
  new RegExp(
    `^${T3_CHILD_PREFIX}Act as the (?:review|research|design|test|implementation|general) sub-agent for this task\\.`,
    'i',
  ),
]

const READ_ONLY_CHILD_PATTERNS: readonly RegExp[] = [
  new RegExp(`^${T3_CHILD_PREFIX}Act as the (?:review|research) sub-agent for this task\\.`, 'i'),
]

export function resolveWorkspaceDir(input: StopHookInput): string {
  const candidates = [input.workspacePaths?.[0], input.cwd]
  for (const candidate of candidates) {
    if (candidate && existsSync(join(candidate, 'scripts/verify.ts'))) {
      return candidate
    }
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

export function extractUserInputText(content: string): string {
  const lowercaseMatch = /<user_request>([\s\S]*?)<\/user_request>/.exec(content)
  if (lowercaseMatch?.[1] !== undefined) {
    return lowercaseMatch[1].trim()
  }

  const withoutInstructions = content
    .replace(/<t3_code_instructions>[\s\S]*?<\/t3_code_instructions>/g, '')
    .replace(/<runtime_info>[\s\S]*?<\/runtime_info>/g, '')
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/g, '')

  const uppercaseMatch = /<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/.exec(withoutInstructions)
  if (uppercaseMatch?.[1] !== undefined) {
    return uppercaseMatch[1].trim()
  }

  return withoutInstructions.trim()
}

export function isReadOnlyChildTranscript(transcriptContent: string): boolean {
  for (const line of transcriptContent.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    let row: TranscriptRow
    try {
      row = JSON.parse(trimmed) as TranscriptRow
    } catch {
      continue
    }
    if (row.type !== 'USER_INPUT') continue
    const extracted = extractUserInputText(row.content ?? '')
    const isDelegatedChild = DELEGATED_CHILD_PATTERNS.some((pattern) => pattern.test(extracted))
    return (
      READ_ONLY_CHILD_PATTERNS.some((pattern) => pattern.test(extracted)) ||
      (isDelegatedChild && /\bstrictly read-only\b/i.test(extracted))
    )
  }
  return false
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

  const transcriptText = input.transcriptPath ? deps.readTranscript(input.transcriptPath) : null
  if (transcriptText !== null && isReadOnlyChildTranscript(transcriptText)) {
    return {}
  }

  const cwd = resolveWorkspaceDir(input)
  if (!deps.hasInstalledDeps(cwd) || !deps.hasRepoChanges(cwd)) {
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

export function resolveTranscriptPath(transcriptPath: string): string {
  if (transcriptPath.endsWith('transcript.jsonl')) {
    const fullPath = transcriptPath.replace(/transcript\.jsonl$/, 'transcript_full.jsonl')
    if (existsSync(fullPath)) {
      return fullPath
    }
  }
  return transcriptPath
}

export function hasRepoChanges(cwd: string): boolean {
  const statusRes = Bun.spawnSync(['git', 'status', '--porcelain'], {
    cwd,
    stdout: 'pipe',
    stderr: 'ignore',
  })
  if (statusRes.exitCode === 0 && statusRes.stdout.toString('utf8').trim().length > 0) {
    return true
  }
  const base = resolveDefaultBase(cwd)
  if (!base) return false
  const changed = getChangedFiles(base, cwd)
  return changed.ok && changed.files.length > 0
}

const defaultDeps: StopHookDeps = {
  hasInstalledDeps: (cwd) => existsSync(join(cwd, 'node_modules')),
  hasRepoChanges,
  readTranscript: (transcriptPath) => {
    const targetPath = resolveTranscriptPath(transcriptPath)
    if (!existsSync(targetPath)) return null
    try {
      return readFileSync(targetPath, 'utf8')
    } catch {
      return null
    }
  },
  runAffectedVerify: (cwd) => {
    const res = Bun.spawnSync(['bun', 'scripts/verify.ts', '--affected', '--json'], {
      cwd,
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
      timeout: 35_000,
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

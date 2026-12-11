import { existsSync, readFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import process from 'node:process'
import { getChangedFiles, resolveDefaultBase } from './verify'

export const MAX_STOP_RETRIES = 4
export const MAX_REVIEW_ROUNDS = 2
export const REQUIRED_REVIEW_PROVIDER = 'antigravity'
export const REQUIRED_REVIEW_MODELS = ['gemini-4-carbon', 'gemini-4-neon'] as const

export type RequiredReviewModel = (typeof REQUIRED_REVIEW_MODELS)[number]

export interface StopHookInput {
  conversationId?: string
  executionNum?: number
  terminationReason?: string
  error?: string
  fullyIdle?: boolean
  continuationActive?: boolean
  workspacePaths?: string[]
  transcriptPath?: string
  artifactDirectoryPath?: string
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

export interface TranscriptAnalysis {
  isDelegatedChild: boolean
  isReadOnlyChild: boolean
  lastMutationStep: number | null
  reviewedModelsAfterLastMutation: Set<RequiredReviewModel>
  reviewRoundsSinceLastUserPrompt: number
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

interface TranscriptToolCall {
  name?: string
  args?: Record<string, unknown>
}

interface TranscriptRow {
  step_index?: number
  source?: string
  type?: string
  status?: string
  content?: string
  tool_calls?: TranscriptToolCall[]
}

interface ShellSegment {
  raw: string
  unquoted: string
  separatorBefore: string | null
}

const DEFAULT_ROOT = resolve(import.meta.dir, '..')

const NON_HUMAN_INPUT_PATTERNS: readonly RegExp[] = [
  /^Delegated task\s+\S+\s+in child thread\s+\S+/,
  /^<t3_code_task_notification\b/i,
  /^\[T3 Code:/,
  /^Mandatory review gate\b/,
  /^bun run verify --affected failed\b/,
  /^Stop-hook verify failed\b/,
]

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

const WRAPPER_PREFIX_RE =
  /^(?:(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)|(?:sudo(?:\s+-[A-Za-z]+)*\s+)|(?:env(?:\s+-[A-Za-z]+)*\s+)|(?:command\s+)|(?:exec\s+)|(?:time\s+)|(?:nice(?:\s+-n\s+\S+)?\s+)|(?:nohup\s+)|(?:timeout\s+\S+\s+))+/

const ACP_DELEGATE_CMD_RE =
  /^(?:(?:"[^"]*"|'[^']*'|\$\{[^}]+\}|\S*node\S*)\s+){0,2}acp-mcp-call\s+delegate_task(?:\s|$)/

const MUTATING_VERB_RE = /^(?:rm|mv|cp|mkdir|touch|chmod|chown|ln|patch|apply_patch|tee)(?:\s|$)/

const MUTATING_GIT_RE =
  /^git(?:\s+-[cC]\s+\S+)*\s+(?:(?:checkout|switch|reset|revert|cherry-pick|merge|rebase|pull|apply|am|mv|rm|restore|clean)(?:\s|$)|stash(?:\s+(?:push|pop|apply|drop|clear)(?:\s|$)|\s+-|$))/

const PKG_FORMAT_RE = /^(?:bun|npm|pnpm|yarn)\s+(?:run\s+)?(?:format|fmt)(?!:)(?:\s|$)/
const PKG_MUTATING_RE =
  /^(?:bun|npm|pnpm|yarn)\s+(?:run\s+)?(?:lint:fix|db:generate|install|add|remove|update)(?:\s|$)/

const INLINE_EXEC_RE = /^(?:bun|node|tsx|python3?)\b.*\s(?:-e|--eval|-c)(?:\s|$)/
const INLINE_WRITE_RE =
  /\b(?:writeFileSync|appendFileSync|writeFile|rmSync|unlinkSync|renameSync|cpSync|mkdirSync|Bun\.write|write_text|write_bytes)\b|\bos\.(?:remove|unlink|rename|replace)\b|\bshutil\.|\bopen\s*\([^)]*['"][wa]/

const SUBSHELL_DASH_C_RE = /^(?:sh|bash|zsh|dash)\b(?:\s+-[a-zA-Z]+)*\s+-[a-zA-Z]*c\b/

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

function parseToolArgValue(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw
  const trimmed = raw.trim()
  if (!trimmed) return ''
  try {
    return JSON.parse(trimmed) as unknown
  } catch {
    return raw
  }
}

function parseJsonObject(raw: unknown): Record<string, unknown> | null {
  const first = parseToolArgValue(raw)
  const second =
    typeof first === 'string' && first.trim().startsWith('{') ? parseToolArgValue(first) : first
  if (second && typeof second === 'object' && !Array.isArray(second)) {
    return second as Record<string, unknown>
  }
  return null
}

function isInsideDir(targetPath: string, dirPath: string): boolean {
  const normTarget = resolve(targetPath)
  const normDir = resolve(dirPath)
  return normTarget === normDir || normTarget.startsWith(`${normDir}${sep}`)
}

export function isWorkspaceFilePath(
  filePath: string,
  cwd: string,
  artifactDirectoryPath?: string,
): boolean {
  const trimmed = filePath.trim()
  if (!trimmed) return false
  const resolved = resolve(cwd, trimmed)
  if (!isInsideDir(resolved, cwd)) return false
  if (artifactDirectoryPath && isInsideDir(resolved, artifactDirectoryPath)) return false
  return true
}

function stripOuterSubshellParens(text: string): string {
  let current = text.trim()
  while (current.startsWith('(')) {
    current = current.slice(1).trim()
  }
  while (current.endsWith(')')) {
    current = current.slice(0, -1).trim()
  }
  return current
}

function splitShellSegments(command: string): ShellSegment[] {
  const segments: ShellSegment[] = []
  let rawBuf = ''
  let unquotedBuf = ''
  let separatorBefore: string | null = null
  let inSingle = false
  let inDouble = false

  const flush = (nextSeparator: string | null): void => {
    const raw = stripOuterSubshellParens(rawBuf)
    const unquoted = stripOuterSubshellParens(unquotedBuf)
    if (raw) {
      segments.push({ raw, unquoted, separatorBefore })
    }
    rawBuf = ''
    unquotedBuf = ''
    separatorBefore = nextSeparator
  }

  for (let i = 0; i < command.length; i++) {
    const ch = command[i]!
    const prev = i > 0 ? command[i - 1] : undefined
    const next = command[i + 1]

    if (inSingle) {
      rawBuf += ch
      if (ch === "'") {
        inSingle = false
        unquotedBuf += "'"
      }
      continue
    }

    if (inDouble) {
      rawBuf += ch
      if (ch === '\\' && next !== undefined) {
        rawBuf += next
        i++
        continue
      }
      if (ch === '"') {
        inDouble = false
        unquotedBuf += '"'
      }
      continue
    }

    if (ch === '\\' && next !== undefined) {
      rawBuf += ch + next
      unquotedBuf += ch + next
      i++
      continue
    }

    // Strip unquoted shell comments (# at start of word) until newline.
    if (ch === '#' && (prev === undefined || /[\s;|&(\n]/.test(prev))) {
      while (i < command.length && command[i] !== '\n') {
        i++
      }
      if (command[i] === '\n') {
        flush('\n')
      }
      continue
    }

    if (ch === "'") {
      inSingle = true
      rawBuf += ch
      unquotedBuf += "'"
      continue
    }

    if (ch === '"') {
      inDouble = true
      rawBuf += ch
      unquotedBuf += '"'
      continue
    }

    if (ch === '\n' || ch === ';') {
      flush(ch)
      continue
    }

    if (ch === '&' && next === '&') {
      flush('&&')
      i++
      continue
    }

    if (ch === '|' && next === '|') {
      flush('||')
      i++
      continue
    }

    if (ch === '|') {
      flush('|')
      continue
    }

    rawBuf += ch
    unquotedBuf += ch
  }

  flush(null)
  return segments
}

function stripLeadingCommandWrappers(segment: string): string {
  let current = segment.trim()
  while (true) {
    const next = current.replace(WRAPPER_PREFIX_RE, '').trim()
    if (next === current) return current
    current = next
  }
}

function hasUnsafeOutputRedirect(unquotedSegment: string): boolean {
  const cleaned = unquotedSegment
    .replace(/(?:[0-9]?>&[0-9]|(?:[0-9]|&)?>\s*\/dev\/null)(?=\s|$)/g, ' ')
    .replace(/<<-?\s*\S+/g, '')
  return /(?:^|[^=!<>-])>>?(?![=&>])/.test(cleaned)
}

function isMutatingSegment(segment: ShellSegment, depth = 0): boolean {
  const cmd = stripLeadingCommandWrappers(segment.unquoted)
  if (!cmd) return false

  if (ACP_DELEGATE_CMD_RE.test(cmd)) {
    return hasUnsafeOutputRedirect(cmd)
  }

  if (depth < 2 && SUBSHELL_DASH_C_RE.test(cmd)) {
    const rawCmd = stripLeadingCommandWrappers(segment.raw)
    const flagMatch = SUBSHELL_DASH_C_RE.exec(rawCmd)
    if (flagMatch) {
      const inner = readNextShellToken(rawCmd, flagMatch.index + flagMatch[0].length)
      if (
        inner &&
        splitShellSegments(inner).some((nested) => isMutatingSegment(nested, depth + 1))
      ) {
        return true
      }
    }
  }

  if (MUTATING_VERB_RE.test(cmd)) return true
  if (MUTATING_GIT_RE.test(cmd)) return true
  if (PKG_MUTATING_RE.test(cmd)) return true
  if (PKG_FORMAT_RE.test(cmd) && !/\s--check(?:\s|$)/.test(cmd)) return true
  if (/^(?:sed|perl)\b.*\s-i(?:\S*|\s|$)/.test(cmd)) return true
  if (/^oxlint\b.*\s--fix(?:\s|$)/.test(cmd)) return true
  if (/^prettier\b.*\s--write(?:\s|$)/.test(cmd)) return true
  if (/^xargs\b.*\s(?:rm|mv|cp|touch|chmod|chown|sed\s+-i)(?:\s|$)/.test(cmd)) return true
  if (/-exec\s+(?:rm|mv|cp|touch|chmod|chown|sed\s+-i)(?:\s|$)/.test(cmd)) return true
  if (INLINE_EXEC_RE.test(cmd) && INLINE_WRITE_RE.test(segment.raw)) return true

  return hasUnsafeOutputRedirect(cmd)
}

export function isMutatingShellCommand(command: string): boolean {
  const trimmed = command.trim()
  if (!trimmed) return false
  return splitShellSegments(trimmed).some((segment) => isMutatingSegment(segment, 0))
}

function isRequiredReviewModel(value: unknown): value is RequiredReviewModel {
  return typeof value === 'string' && (REQUIRED_REVIEW_MODELS as readonly string[]).includes(value)
}

function readNextShellToken(input: string, startIndex: number): string | null {
  let i = startIndex
  while (i < input.length && /\s/.test(input[i]!)) i++
  if (i >= input.length) return null

  let token = ''
  while (i < input.length) {
    const ch = input[i]!
    if (/\s/.test(ch)) break

    if (ch === "'") {
      i++
      while (i < input.length && input[i] !== "'") {
        token += input[i]
        i++
      }
      if (input[i] === "'") i++
      continue
    }

    if (ch === '"') {
      i++
      while (i < input.length && input[i] !== '"') {
        if (input[i] === '\\' && i + 1 < input.length) {
          const escaped = input[i + 1]!
          if (escaped === '"' || escaped === '\\' || escaped === '$' || escaped === '`') {
            token += escaped
            i += 2
            continue
          }
        }
        token += input[i]
        i++
      }
      if (input[i] === '"') i++
      continue
    }

    if (ch === '\\' && i + 1 < input.length) {
      token += input[i + 1]
      i += 2
      continue
    }

    token += ch
    i++
  }

  return token || null
}

function extractAcpDelegatePayloads(
  command: string,
  options?: { allowFallbackSeparators?: boolean },
): Record<string, unknown>[] {
  const payloads: Record<string, unknown>[] = []
  const segments = splitShellSegments(command)
  for (const segment of segments) {
    if (
      !options?.allowFallbackSeparators &&
      payloads.length > 0 &&
      segment.separatorBefore !== '&&' &&
      segment.separatorBefore !== '\n'
    ) {
      continue
    }
    const unquotedCmd = stripLeadingCommandWrappers(segment.unquoted)
    if (!ACP_DELEGATE_CMD_RE.test(unquotedCmd)) continue

    const rawCmd = stripLeadingCommandWrappers(segment.raw)
    const match = ACP_DELEGATE_CMD_RE.exec(rawCmd)
    if (!match) continue
    const token = readNextShellToken(rawCmd, match.index + match[0].length)
    if (!token) continue
    const parsed = parseJsonObject(token)
    if (parsed) payloads.push(parsed)
  }
  return payloads
}

function extractReviewModelFromPayload(
  payload: Record<string, unknown> | null,
): RequiredReviewModel | null {
  if (!payload) return null
  const role = parseToolArgValue(payload.role)
  if (role !== 'review') return null

  const isolation = parseToolArgValue(payload.isolation)
  if (isolation !== undefined && isolation !== '' && isolation !== 'shared') {
    return null
  }

  const target = parseJsonObject(payload.target)
  if (!target) return null

  const provider = parseToolArgValue(target.providerInstanceId)
  if (provider !== undefined && provider !== '' && provider !== REQUIRED_REVIEW_PROVIDER) {
    return null
  }

  const driverKind = parseToolArgValue(target.driverKind)
  if (driverKind !== undefined && driverKind !== '' && driverKind !== REQUIRED_REVIEW_PROVIDER) {
    return null
  }

  const model = parseToolArgValue(target.model)
  return isRequiredReviewModel(model) ? model : null
}

function extractDelegatePayloads(
  toolCall: TranscriptToolCall,
  options?: { allowFallbackSeparators?: boolean },
): Record<string, unknown>[] {
  const name = toolCall.name ?? ''
  const args = toolCall.args ?? {}

  if (name === 'call_mcp_tool') {
    const serverName = parseToolArgValue(args.ServerName)
    if (serverName !== 't3-code') return []
    const toolName = parseToolArgValue(args.ToolName)
    const mcpArgs = parseJsonObject(args.Arguments)
    if (!mcpArgs) return []
    if (toolName === 'delegate_task') {
      return [mcpArgs]
    }
    if (toolName === 'tool_call') {
      const calledName = parseToolArgValue(mcpArgs.name)
      if (calledName !== 'delegate_task') return []
      const parsed = parseJsonObject(mcpArgs.arguments)
      return parsed ? [parsed] : []
    }
    return []
  }

  if (name === 'mcp_t3-code_tool_call') {
    const calledName = parseToolArgValue(args.name)
    if (calledName !== 'delegate_task') return []
    const parsed = parseJsonObject(args.arguments)
    return parsed ? [parsed] : []
  }

  if (name === 'mcp_t3-code_delegate_task' || name === 'delegate_task') {
    return [args]
  }

  if (name === 'run_command') {
    const command = parseToolArgValue(args.CommandLine)
    if (typeof command !== 'string') return []
    return extractAcpDelegatePayloads(command, options)
  }

  return []
}

export function extractReviewDelegateModels(toolCall: TranscriptToolCall): RequiredReviewModel[] {
  const models: RequiredReviewModel[] = []
  for (const payload of extractDelegatePayloads(toolCall)) {
    const model = extractReviewModelFromPayload(payload)
    if (model) models.push(model)
  }
  return models
}

export function extractReviewDelegateModel(
  toolCall: TranscriptToolCall,
): RequiredReviewModel | null {
  return extractReviewDelegateModels(toolCall)[0] ?? null
}

function isWriteCapableDelegation(toolCall: TranscriptToolCall): boolean {
  const name = toolCall.name ?? ''
  const args = toolCall.args ?? {}

  if (name === 'run_workflow') return true

  if (name === 'invoke_subagent') {
    const typeName = parseToolArgValue(args.TypeName)
    const workspace = parseToolArgValue(args.Workspace)
    if (workspace === 'branch' || workspace === 'share') return false
    return typeName !== 'research' && typeName !== 'image-generator'
  }

  const payloads = extractDelegatePayloads(toolCall, { allowFallbackSeparators: true })
  for (const payload of payloads) {
    const role = parseToolArgValue(payload.role)
    const isolation = parseToolArgValue(payload.isolation)
    if (isolation === 'worktree') continue
    if (role !== 'review' && role !== 'research') return true
  }

  return false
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

export function isDelegateWakeupInput(content: string, source?: string): boolean {
  if (source && source !== 'USER_EXPLICIT') return true
  const payload = extractUserInputText(content)
  if (!payload) return true
  return NON_HUMAN_INPUT_PATTERNS.some((pattern) => pattern.test(payload))
}

function isAtomicCallFailed(row: TranscriptRow | undefined): boolean {
  return row?.status === 'ERROR' || row?.status === 'FAILED' || row?.status === 'CANCELED'
}

function countDistinctLaunchIds(content: string): number {
  const ids = new Set<string>()
  for (const match of content.matchAll(/"taskId"\s*:\s*"([^"]+)"/g)) {
    if (match[1]) ids.add(match[1])
  }
  if (ids.size > 0) return ids.size
  for (const match of content.matchAll(/"childThreadId"\s*:\s*"([^"]+)"/g)) {
    if (match[1]) ids.add(match[1])
  }
  return ids.size
}

function isReviewCallSucceeded(row: TranscriptRow | undefined, expectedCount: number): boolean {
  if (!row || row.type === 'USER_INPUT' || row.type === 'PLANNER_RESPONSE') return false
  if (row.status !== 'DONE') return false
  const content = row.content ?? ''
  if (!content) return false
  if (/Command exited with code\s+[1-9]\d*/.test(content)) return false
  if (/"isError"\s*:\s*true/i.test(content)) return false
  if (/MCP error|Tool call failed/i.test(content)) return false
  if (/"error"\s*:\s*(?!"?null\b|false\b|""\s*[,}])/i.test(content)) return false
  return countDistinctLaunchIds(content) >= expectedCount
}

function collectResultRows(
  rows: readonly TranscriptRow[],
  plannerRowIndex: number,
): TranscriptRow[] {
  const results: TranscriptRow[] = []
  for (let j = plannerRowIndex + 1; j < rows.length; j++) {
    const candidate = rows[j]
    if (!candidate) continue
    if (candidate.type === 'PLANNER_RESPONSE' || candidate.type === 'USER_INPUT') break
    results.push(candidate)
  }
  return results
}

export function analyzeTranscript(
  transcriptContent: string,
  cwd: string,
  artifactDirectoryPath?: string,
): TranscriptAnalysis {
  const rows: TranscriptRow[] = []
  for (const line of transcriptContent.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      rows.push(JSON.parse(trimmed) as TranscriptRow)
    } catch {
      continue
    }
  }

  let sawFirstUserInput = false
  let isDelegatedChild = false
  let isReadOnlyChild = false
  let lastMutationStep: number | null = null
  const reviewedModelsAfterLastMutation = new Set<RequiredReviewModel>()
  let roundCountedForCurrentMutation = false
  let reviewRoundsSinceLastUserPrompt = 0
  let pendingHumanReset = false

  const recordMutation = (step: number): void => {
    if (pendingHumanReset) {
      reviewRoundsSinceLastUserPrompt = 0
      pendingHumanReset = false
    }
    lastMutationStep = step
    reviewedModelsAfterLastMutation.clear()
    roundCountedForCurrentMutation = false
  }

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (!row) continue
    const step = typeof row.step_index === 'number' ? row.step_index : i

    if (row.type === 'USER_INPUT') {
      const content = row.content ?? ''
      const extracted = extractUserInputText(content)
      if (!sawFirstUserInput) {
        sawFirstUserInput = true
        isDelegatedChild = DELEGATED_CHILD_PATTERNS.some((pattern) => pattern.test(extracted))
        isReadOnlyChild =
          READ_ONLY_CHILD_PATTERNS.some((pattern) => pattern.test(extracted)) ||
          (isDelegatedChild && /\bstrictly read-only\b/i.test(extracted))
      } else if (!isDelegateWakeupInput(content, row.source)) {
        pendingHumanReset = true
      }
      continue
    }

    const toolCalls = row.tool_calls
    if (!Array.isArray(toolCalls) || toolCalls.length === 0) continue

    const resultRows = collectResultRows(rows, i)

    // Pass 1: record any workspace mutations in this step first so same-step reviews cannot count.
    for (let tcIdx = 0; tcIdx < toolCalls.length; tcIdx++) {
      const toolCall = toolCalls[tcIdx]
      if (!toolCall) continue
      const resultRow = resultRows[tcIdx]

      const name = toolCall.name ?? ''
      const args = toolCall.args ?? {}

      if (name === 'edit_file' || name === 'write_file') {
        if (isAtomicCallFailed(resultRow)) continue
        const rawPath = parseToolArgValue(args.Path)
        if (
          typeof rawPath === 'string' &&
          isWorkspaceFilePath(rawPath, cwd, artifactDirectoryPath)
        ) {
          recordMutation(step)
        }
        continue
      }

      if (name === 'run_command') {
        if (resultRow?.status === 'CANCELED') continue
        const command = parseToolArgValue(args.CommandLine)
        if (typeof command === 'string' && isMutatingShellCommand(command)) {
          recordMutation(step)
          continue
        }
        if (!isAtomicCallFailed(resultRow) && isWriteCapableDelegation(toolCall)) {
          recordMutation(step)
        }
        continue
      }

      if (!isAtomicCallFailed(resultRow) && isWriteCapableDelegation(toolCall)) {
        recordMutation(step)
      }
    }

    // Pass 2: record review delegations strictly AFTER the last mutation step.
    if (lastMutationStep === null || step <= lastMutationStep) continue

    for (let tcIdx = 0; tcIdx < toolCalls.length; tcIdx++) {
      const toolCall = toolCalls[tcIdx]
      if (!toolCall) continue

      const reviewModels = extractReviewDelegateModels(toolCall)
      if (reviewModels.length === 0) continue

      const resultRow = resultRows[tcIdx]
      if (!isReviewCallSucceeded(resultRow, reviewModels.length)) continue

      for (const reviewModel of reviewModels) {
        reviewedModelsAfterLastMutation.add(reviewModel)
      }

      if (
        !roundCountedForCurrentMutation &&
        REQUIRED_REVIEW_MODELS.every((model) => reviewedModelsAfterLastMutation.has(model))
      ) {
        reviewRoundsSinceLastUserPrompt += 1
        roundCountedForCurrentMutation = true
      }
    }
  }

  return {
    isDelegatedChild,
    isReadOnlyChild,
    lastMutationStep,
    reviewedModelsAfterLastMutation,
    reviewRoundsSinceLastUserPrompt,
  }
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

export function formatReviewRequiredReason(
  missingModels: readonly RequiredReviewModel[],
  attempt: number,
): string {
  const modelsList = missingModels.join(', ')
  return [
    `Mandatory review gate (attempt ${attempt}/${MAX_STOP_RETRIES}): before finishing work, launch fresh read-only review instances via \`delegate_task\` (\`role: "review"\`, \`mode: "async"\`, \`target.providerInstanceId: "${REQUIRED_REVIEW_PROVIDER}"\`) for: ${modelsList}.`,
    'Follow `docs/playbooks/interrogate.md`: run both Carbon (`gemini-4-carbon`) and Neon (`gemini-4-neon`) as new instances in parallel, synthesize findings into Act On / Consider / Noted / Dismissed, and fix all Act On items.',
  ].join('\n')
}

export function evaluateStopHook(input: StopHookInput, deps: StopHookDeps): StopHookOutput {
  if (!shouldRunStopVerify(input)) {
    return {}
  }

  const cwd = resolveWorkspaceDir(input)
  const transcriptText = input.transcriptPath ? deps.readTranscript(input.transcriptPath) : null
  const analysis =
    transcriptText !== null
      ? analyzeTranscript(transcriptText, cwd, input.artifactDirectoryPath)
      : null

  if (analysis !== null && (analysis.isReadOnlyChild || analysis.lastMutationStep === null)) {
    return {}
  }

  if (!deps.hasRepoChanges(cwd)) {
    return {}
  }

  const attempt = (input.executionNum ?? 0) + 1

  if (deps.hasInstalledDeps(cwd)) {
    const res = deps.runAffectedVerify(cwd)
    if (!res.timedOut) {
      let parsed: VerifyJsonReport | null = null
      try {
        parsed = JSON.parse(res.stdout) as VerifyJsonReport
      } catch {
        parsed = null
      }

      if (res.exitCode !== 0 || parsed?.ok !== true) {
        return {
          decision: 'continue',
          reason: formatFailureReason(parsed, res.stderr, attempt),
        }
      }
    }
  }

  if (
    analysis !== null &&
    !analysis.isDelegatedChild &&
    analysis.reviewRoundsSinceLastUserPrompt < MAX_REVIEW_ROUNDS
  ) {
    const missingModels = REQUIRED_REVIEW_MODELS.filter(
      (model) => !analysis.reviewedModelsAfterLastMutation.has(model),
    )
    if (missingModels.length > 0) {
      return {
        decision: 'continue',
        reason: formatReviewRequiredReason(missingModels, attempt),
      }
    }
  }

  return {}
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

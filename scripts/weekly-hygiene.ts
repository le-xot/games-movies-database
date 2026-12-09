import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'

export const AGENTS_MAX_LINES = 120

export interface OutdatedPackage {
  pkg: string
  current: string
  latest: string
  workspace?: string
}

export interface HygieneSummaryInput {
  verifyOk: boolean
  failedChecks: readonly string[]
  agentsLines: number
  agentsMaxLines: number
  outdated: readonly OutdatedPackage[]
  outdatedError?: string
  runUrl?: string
}

const ROOT_DIR = resolve(import.meta.dir, '..')
const ANSI_ESCAPE_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g')

function stripAnsi(text: string): string {
  return text.replace(ANSI_ESCAPE_RE, '')
}

/**
 * Разбирает табличный вывод `bun outdated -r` (`| pkg | current | update | latest | workspace |`).
 */
export function parseOutdatedTable(stdout: string): OutdatedPackage[] {
  const clean = stripAnsi(stdout)
  const items: OutdatedPackage[] = []

  for (const rawLine of clean.split('\n')) {
    const line = rawLine.trim()
    if (!line.startsWith('|')) continue
    const cells = line
      .split('|')
      .map((cell) => cell.trim())
      .filter(Boolean)

    if (cells.length < 4) continue
    const [pkg, current, , latest, workspace] = cells
    if (!pkg || !current || !latest) continue
    if (pkg === 'Package' || /^-+$/.test(pkg)) continue
    if (!/^\d/.test(current) && !/^[\^~]\d/.test(current)) continue

    items.push({ pkg, current, latest, ...(workspace ? { workspace } : {}) })
  }

  return items
}

export function buildHygieneReport(input: HygieneSummaryInput): {
  clean: boolean
  markdown: string
} {
  const agentsOverLimit = input.agentsLines > input.agentsMaxLines
  const hasOutdatedError = Boolean(input.outdatedError)
  // Устаревшие пакеты — информационная сводка; Issue держим открытым только при реальных сбоях.
  const clean = input.verifyOk && !agentsOverLimit && !hasOutdatedError

  const outdatedLine = hasOutdatedError
    ? `ERROR (${input.outdatedError})`
    : `${input.outdated.length} (informational)`

  const lines: string[] = [
    '## Weekly Hygiene Report',
    '',
    `- **\`bun run verify\`:** ${input.verifyOk ? 'PASS' : `FAIL (${input.failedChecks.join(', ')})`}`,
    `- **Root \`AGENTS.md\` size:** ${input.agentsLines} / ${input.agentsMaxLines} lines${agentsOverLimit ? ' (over budget)' : ''}`,
    `- **Outdated packages:** ${outdatedLine}`,
  ]

  if (input.runUrl) {
    lines.push(`- **Workflow run:** ${input.runUrl}`)
  }

  if (input.outdated.length > 0) {
    lines.push(
      '',
      '### Outdated dependencies',
      '',
      '| Package | Workspace | Current | Latest |',
      '| --- | --- | --- | --- |',
    )
    for (const item of input.outdated.slice(0, 30)) {
      lines.push(
        `| \`${item.pkg}\` | \`${item.workspace ?? '-'}\` | \`${item.current}\` | \`${item.latest}\` |`,
      )
    }
    if (input.outdated.length > 30) {
      lines.push('', `_...and ${input.outdated.length - 30} more packages._`)
    }
  }

  lines.push('', '---', '_Generated automatically by `.github/workflows/weekly-gc.yaml`._')
  return { clean, markdown: `${lines.join('\n')}\n` }
}

function parseCliArgs(argv: readonly string[]): {
  markdownOut?: string
  statusOut?: string
} {
  const out: { markdownOut?: string; statusOut?: string } = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--markdown-out') {
      out.markdownOut = argv[i + 1]
      i++
    } else if (arg === '--status-out') {
      out.statusOut = argv[i + 1]
      i++
    }
  }
  return out
}

function main(): void {
  const args = parseCliArgs(process.argv.slice(2))

  const verifyRes = Bun.spawnSync(['bun', 'run', 'verify', '--json'], {
    cwd: ROOT_DIR,
    stdout: 'pipe',
    stderr: 'pipe',
  })

  let verifyOk = verifyRes.exitCode === 0
  let failedChecks: string[] = []
  try {
    const parsed = JSON.parse(verifyRes.stdout.toString('utf8')) as {
      ok?: boolean
      checks?: { name: string; ok: boolean }[]
    }
    verifyOk = Boolean(parsed.ok)
    failedChecks = (parsed.checks ?? []).filter((c) => !c.ok).map((c) => c.name)
  } catch {
    if (!verifyOk) failedChecks = ['verify-json-parse']
  }

  const outdatedRes = Bun.spawnSync(['bun', 'outdated', '-r'], {
    cwd: ROOT_DIR,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const outdatedError =
    outdatedRes.exitCode !== 0
      ? outdatedRes.stderr.toString('utf8').trim() ||
        `bun outdated -r exited ${outdatedRes.exitCode}`
      : undefined
  const outdated = outdatedError ? [] : parseOutdatedTable(outdatedRes.stdout.toString('utf8'))

  const agentsContent = readFileSync(resolve(ROOT_DIR, 'AGENTS.md'), 'utf8')
  const agentsLines = agentsContent.trimEnd().split('\n').length

  const report = buildHygieneReport({
    verifyOk,
    failedChecks,
    agentsLines,
    agentsMaxLines: AGENTS_MAX_LINES,
    outdated,
    outdatedError,
    runUrl: process.env.HYGIENE_RUN_URL,
  })

  if (args.markdownOut) {
    writeFileSync(args.markdownOut, report.markdown, 'utf8')
  } else {
    process.stdout.write(report.markdown)
  }

  if (args.statusOut) {
    writeFileSync(args.statusOut, report.clean ? 'clean\n' : 'needs-attention\n', 'utf8')
  }
}

if (import.meta.main) {
  main()
}

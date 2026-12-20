import { resolve } from 'node:path'
import process from 'node:process'

export const SEMVER_TAG_RE = /^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/
const FEAT_COMMIT_RE = /^feat(?:\([^)]+\))?!?:/i

export interface SemverVersion {
  major: number
  minor: number
  patch: number
}

type BumpKind = 'patch' | 'minor' | 'major'

export interface ReleaseOptions {
  target: string | null
  push: boolean
  dryRun: boolean
  help: boolean
}

export interface SpawnResult {
  exitCode: number
  stdout: string
  stderr: string
}

export type GitRunner = (args: readonly string[]) => SpawnResult

const ROOT_DIR = resolve(import.meta.dir, '..')

const USAGE = `Usage: bun run release <auto|patch|minor|major|vX.Y.Z> [options]

Creates an annotated SemVer release tag on master (synced with origin/master).
In --dry-run mode, previews the next tag against origin/master from any branch or worktree.
Pushing the tag triggers the CI & Release workflow (tests, GHCR images, Argo CD deploy, GitHub Release).

Versioning policy:
  auto          Infer minor (if any feat commit since last tag) or patch otherwise; never auto-bumps major
  patch|minor   Explicit patch/minor bump from latest vX.Y.Z tag
  major|vX.Y.Z  Explicit major bump or exact SemVer tag (only when requested explicitly)

Options:
  --push        Push the created tag to origin immediately (rolls back local tag if push fails)
  --dry-run     Preview the release tag against origin/master without creating or pushing it
  -h, --help    Show this help message

Examples:
  bun run release v3.0.0 --dry-run
  bun run release v3.0.0 --push
  bun run release auto --dry-run
  bun run release auto --push
`

export function parseSemverTag(tag: string): SemverVersion | null {
  const match = SEMVER_TAG_RE.exec(tag.trim())
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  }
}

function formatSemverTag(version: SemverVersion): string {
  return `v${version.major}.${version.minor}.${version.patch}`
}

export function compareSemver(a: SemverVersion, b: SemverVersion): number {
  if (a.major !== b.major) return a.major - b.major
  if (a.minor !== b.minor) return a.minor - b.minor
  return a.patch - b.patch
}

export function findLatestReleaseTag(tags: readonly string[]): string | null {
  let latest: { tag: string; parsed: SemverVersion } | null = null

  for (const raw of tags) {
    const tag = raw.trim()
    const parsed = parseSemverTag(tag)
    if (!parsed) continue
    if (!latest || compareSemver(parsed, latest.parsed) > 0) {
      latest = { tag, parsed }
    }
  }

  return latest?.tag ?? null
}

/**
 * Определяет автоматический бамп (только `minor` или `patch`) по списку коммитов
 * со времени последнего релиз-тега. Мажорная версия автоматически никогда не повышается.
 */
export function detectAutoBump(commitSubjects: readonly string[]): 'minor' | 'patch' {
  const subjects = commitSubjects.map((s) => s.trim()).filter(Boolean)
  if (subjects.length === 0) {
    throw new Error('No new commits since the latest release tag.')
  }
  return subjects.some((subject) => FEAT_COMMIT_RE.test(subject)) ? 'minor' : 'patch'
}

export function resolveNextTag(
  target: string,
  latestTag: string | null,
  commitSubjectsSinceLatest: readonly string[] = [],
): string {
  const trimmed = target.trim()
  const latestParsed = latestTag ? parseSemverTag(latestTag) : null

  if (trimmed === 'auto' || trimmed === 'patch' || trimmed === 'minor' || trimmed === 'major') {
    if (!latestParsed) {
      throw new Error(
        `No existing vMAJOR.MINOR.PATCH tag found to bump "${trimmed}". Specify an explicit version (e.g. v3.0.0).`,
      )
    }

    const bump: BumpKind = trimmed === 'auto' ? detectAutoBump(commitSubjectsSinceLatest) : trimmed

    const next: SemverVersion =
      bump === 'major'
        ? { major: latestParsed.major + 1, minor: 0, patch: 0 }
        : bump === 'minor'
          ? { major: latestParsed.major, minor: latestParsed.minor + 1, patch: 0 }
          : { major: latestParsed.major, minor: latestParsed.minor, patch: latestParsed.patch + 1 }

    return formatSemverTag(next)
  }

  const normalized = trimmed.startsWith('v') ? trimmed : `v${trimmed}`
  const parsed = parseSemverTag(normalized)
  if (!parsed) {
    throw new Error(
      `Invalid release version "${target}". Expected auto, patch, minor, major, or SemVer vMAJOR.MINOR.PATCH (e.g. v3.0.0).`,
    )
  }

  if (latestParsed && compareSemver(parsed, latestParsed) <= 0) {
    throw new Error(
      `Release tag ${normalized} must be greater than latest release tag ${latestTag}.`,
    )
  }

  return normalized
}

export function parseReleaseArgs(argv: readonly string[]): ReleaseOptions {
  const options: ReleaseOptions = {
    target: null,
    push: false,
    dryRun: false,
    help: false,
  }

  for (const arg of argv) {
    if (arg === '--push') {
      options.push = true
    } else if (arg === '--dry-run') {
      options.dryRun = true
    } else if (arg === '-h' || arg === '--help') {
      options.help = true
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`)
    } else if (options.target === null) {
      options.target = arg
    } else {
      throw new Error(`Unexpected extra argument: ${arg}`)
    }
  }

  return options
}

function defaultGitRunner(args: readonly string[]): SpawnResult {
  const result = Bun.spawnSync(['git', ...args], {
    cwd: ROOT_DIR,
    stdin: 'inherit',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  return {
    exitCode: result.exitCode ?? 1,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  }
}

function mustGit(runGit: GitRunner, args: readonly string[]): string {
  const res = runGit(args)
  if (res.exitCode !== 0) {
    const detail = res.stderr.trim() || res.stdout.trim() || `exit code ${res.exitCode}`
    throw new Error(`git ${args.join(' ')} failed: ${detail}`)
  }
  return res.stdout.trim()
}

export interface ReleaseResult {
  tag: string
  previousTag: string | null
  commit: string
  subject: string
  commitsSincePrevious: number | null
  pushed: boolean
  dryRun: boolean
}

export function runRelease(
  options: ReleaseOptions,
  runGit: GitRunner = defaultGitRunner,
): ReleaseResult {
  if (!options.target) {
    throw new Error('Missing release version or bump kind (auto | patch | minor | major | vX.Y.Z).')
  }

  if (!options.dryRun) {
    const status = mustGit(runGit, ['status', '--porcelain'])
    if (status.length > 0) {
      throw new Error(
        'Working tree is not clean. Commit or stash changes before creating a release.',
      )
    }

    const branch = mustGit(runGit, ['rev-parse', '--abbrev-ref', 'HEAD'])
    if (branch !== 'master') {
      throw new Error(`Releases must be cut from master (current branch: ${branch}).`)
    }
  }

  mustGit(runGit, ['fetch', 'origin', 'master', '--tags'])

  const originMasterSha = mustGit(runGit, ['rev-parse', 'origin/master'])
  if (!options.dryRun) {
    const headSha = mustGit(runGit, ['rev-parse', 'HEAD'])
    if (headSha !== originMasterSha) {
      throw new Error(
        `Local master (${headSha.slice(0, 8)}) does not match origin/master (${originMasterSha.slice(0, 8)}). Pull or push first.`,
      )
    }
  }

  const targetRef = options.dryRun ? 'origin/master' : 'HEAD'
  const rawTags = mustGit(runGit, ['tag', '--list', 'v*.*.*'])
  const tags = rawTags ? rawTags.split('\n') : []
  const previousTag = findLatestReleaseTag(tags)

  if (previousTag) {
    const previousSha = mustGit(runGit, ['rev-parse', `${previousTag}^{commit}`])
    if (previousSha === originMasterSha) {
      throw new Error(
        `Commit ${originMasterSha.slice(0, 8)} is already tagged as ${previousTag}. No new commits to release.`,
      )
    }
  }

  const subjectsSincePrevious = previousTag
    ? mustGit(runGit, ['log', '--no-merges', '--format=%s', `${previousTag}..${targetRef}`])
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
    : []

  const tag = resolveNextTag(options.target, previousTag, subjectsSincePrevious)
  const subject = mustGit(runGit, ['log', '-1', '--format=%s', targetRef])
  const commitsSincePrevious = previousTag ? subjectsSincePrevious.length : null

  if (!options.dryRun) {
    mustGit(runGit, ['tag', '-a', tag, '-m', `Release ${tag}`])
    if (options.push) {
      try {
        mustGit(runGit, ['push', 'origin', `refs/tags/${tag}`])
      } catch (error) {
        runGit(['tag', '-d', tag])
        throw error
      }
    }
  }

  return {
    tag,
    previousTag,
    commit: originMasterSha,
    subject,
    commitsSincePrevious,
    pushed: !options.dryRun && options.push,
    dryRun: options.dryRun,
  }
}

if (import.meta.main) {
  try {
    const options = parseReleaseArgs(process.argv.slice(2))
    if (options.help) {
      console.log(USAGE)
      process.exit(0)
    }

    const result = runRelease(options)
    const modeLabel = result.dryRun ? '[dry-run] ' : ''
    console.log(`${modeLabel}Release tag: ${result.tag}`)
    console.log(`  Commit:   ${result.commit.slice(0, 8)} (${result.subject})`)
    console.log(
      `  Previous: ${result.previousTag ?? 'none'}${result.commitsSincePrevious !== null ? ` (${result.commitsSincePrevious} commit(s) since previous release)` : ''}`,
    )

    if (result.dryRun) {
      console.log(`  Would run: git tag -a ${result.tag} -m "Release ${result.tag}"`)
      if (options.push) {
        console.log(`  Would run: git push origin refs/tags/${result.tag}`)
      }
    } else if (result.pushed) {
      console.log(`  Pushed ${result.tag} to origin — CI & Release workflow will deploy it.`)
    } else {
      console.log(`  Created local annotated tag ${result.tag}.`)
      console.log(`  Next step: git push origin refs/tags/${result.tag}`)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`Error: ${message}`)
    process.exit(1)
  }
}

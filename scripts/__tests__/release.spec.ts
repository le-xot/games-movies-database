import { describe, expect, it } from 'bun:test'
import {
  compareSemver,
  detectAutoBump,
  findLatestReleaseTag,
  type GitRunner,
  parseReleaseArgs,
  parseSemverTag,
  resolveNextTag,
  runRelease,
  type SpawnResult,
} from '../release'

function ok(stdout = ''): SpawnResult {
  return { exitCode: 0, stdout, stderr: '' }
}

function fail(stderr = '', exitCode = 1): SpawnResult {
  return { exitCode, stdout: '', stderr }
}

describe('scripts/release', () => {
  describe('parseSemverTag & compareSemver', () => {
    it('parses valid vMAJOR.MINOR.PATCH tags', () => {
      expect(parseSemverTag('v3.0.0')).toEqual({ major: 3, minor: 0, patch: 0 })
      expect(parseSemverTag('v0.12.34')).toEqual({ major: 0, minor: 12, patch: 34 })
    })

    it('rejects non-semver, prerelease, and leading-zero tags', () => {
      expect(parseSemverTag('3.0.0')).toBeNull()
      expect(parseSemverTag('v3.0')).toBeNull()
      expect(parseSemverTag('v03.0.0')).toBeNull()
      expect(parseSemverTag('v3.0.0-rc.1')).toBeNull()
      expect(parseSemverTag('pre-elysia')).toBeNull()
    })

    it('compares versions numerically rather than lexicographically', () => {
      expect(
        compareSemver({ major: 3, minor: 10, patch: 0 }, { major: 3, minor: 2, patch: 9 }),
      ).toBeGreaterThan(0)
      expect(
        compareSemver({ major: 3, minor: 0, patch: 1 }, { major: 3, minor: 0, patch: 1 }),
      ).toBe(0)
    })
  })

  describe('findLatestReleaseTag', () => {
    it('ignores non-semver tags and picks the highest numeric version', () => {
      expect(
        findLatestReleaseTag(['pre-elysia', 'v3.0.0', 'v3.10.0', 'v3.2.5', 'v3.11.0-rc.1']),
      ).toBe('v3.10.0')
    })

    it('returns null when no semver tags exist', () => {
      expect(findLatestReleaseTag(['pre-elysia', ''])).toBeNull()
    })
  })

  describe('detectAutoBump', () => {
    it('returns minor when at least one feat commit is present (case-insensitive, even with !)', () => {
      expect(detectAutoBump(['fix(frontend): typo', 'feat(admin): add viewer'])).toBe('minor')
      expect(detectAutoBump(['feat!: breaking change without explicit major'])).toBe('minor')
      expect(detectAutoBump(['feat(api)!: scoped breaking change'])).toBe('minor')
      expect(detectAutoBump(['FEAT: uppercase conventional prefix'])).toBe('minor')
    })

    it('returns patch when there are only fixes, perf, refactor, chore, docs, reverts, or non-feat prefixes', () => {
      expect(
        detectAutoBump([
          'fix(frontend): remove unused font preloads',
          'perf: precompress brotli',
          'chore(deploy): cleanup',
          'docs: update readme',
          'feature: non-conventional prefix',
          'Revert "feat(ui): new view"',
        ]),
      ).toBe('patch')
    })

    it('throws when there are no new commits', () => {
      expect(() => detectAutoBump([])).toThrow(/No new commits/)
    })
  })

  describe('resolveNextTag', () => {
    it('allows explicit initial version with or without v prefix', () => {
      expect(resolveNextTag('v3.0.0', null)).toBe('v3.0.0')
      expect(resolveNextTag('3.0.0', null)).toBe('v3.0.0')
    })

    it('rejects bump keywords when no previous release tag exists', () => {
      expect(() => resolveNextTag('patch', null)).toThrow(/No existing vMAJOR\.MINOR\.PATCH tag/)
      expect(() => resolveNextTag('auto', null)).toThrow(/No existing vMAJOR\.MINOR\.PATCH tag/)
    })

    it('computes patch, minor, major, and auto bumps', () => {
      expect(resolveNextTag('patch', 'v3.0.0')).toBe('v3.0.1')
      expect(resolveNextTag('minor', 'v3.0.5')).toBe('v3.1.0')
      expect(resolveNextTag('major', 'v3.4.2')).toBe('v4.0.0')
      expect(resolveNextTag('auto', 'v3.0.0', ['fix: small bug'])).toBe('v3.0.1')
      expect(resolveNextTag('auto', 'v3.0.1', ['fix: bug', 'feat(ui): new view'])).toBe('v3.1.0')
    })

    it('rejects explicit version less than or equal to latest tag', () => {
      expect(() => resolveNextTag('v3.0.0', 'v3.0.0')).toThrow(/must be greater than/)
      expect(() => resolveNextTag('v2.9.9', 'v3.0.0')).toThrow(/must be greater than/)
    })

    it('rejects invalid version strings', () => {
      expect(() => resolveNextTag('v3.0', 'v2.0.0')).toThrow(/Invalid release version/)
    })
  })

  describe('parseReleaseArgs', () => {
    it('parses target, flags, and help in any order', () => {
      expect(parseReleaseArgs(['--dry-run', 'v3.0.0', '--push'])).toEqual({
        target: 'v3.0.0',
        push: true,
        dryRun: true,
        help: false,
      })
      expect(parseReleaseArgs(['-h'])).toEqual({
        target: null,
        push: false,
        dryRun: false,
        help: true,
      })
      expect(parseReleaseArgs(['--help'])).toEqual({
        target: null,
        push: false,
        dryRun: false,
        help: true,
      })
    })

    it('rejects unknown flags and extra positional args', () => {
      expect(() => parseReleaseArgs(['--nope'])).toThrow(/Unknown option/)
      expect(() => parseReleaseArgs(['v3.0.0', 'v3.0.1'])).toThrow(/Unexpected extra argument/)
    })
  })

  describe('runRelease', () => {
    function createMockGit(overrides: Record<string, SpawnResult> = {}): {
      calls: string[][]
      runGit: GitRunner
    } {
      const calls: string[][] = []
      const responses: Record<string, SpawnResult> = {
        'status --porcelain': ok(''),
        'rev-parse --abbrev-ref HEAD': ok('master\n'),
        'fetch origin master --tags': ok(''),
        'rev-parse HEAD': ok('abcdef1234567890\n'),
        'rev-parse origin/master': ok('abcdef1234567890\n'),
        'tag --list v*.*.*': ok(''),
        'log -1 --format=%s HEAD': ok('feat(deploy): migrate to k8s\n'),
        'log -1 --format=%s origin/master': ok('feat(deploy): migrate to k8s\n'),
        'tag -a v3.0.0 -m Release v3.0.0': ok(''),
        'push origin refs/tags/v3.0.0': ok(''),
        'tag -d v3.0.0': ok(''),
        ...overrides,
      }

      const runGit: GitRunner = (args) => {
        calls.push([...args])
        const key = args.join(' ')
        return responses[key] ?? fail(`unexpected git call: ${key}`)
      }

      return { calls, runGit }
    }

    it('creates annotated tag locally and skips push when --push is omitted', () => {
      const { calls, runGit } = createMockGit()
      const res = runRelease({ target: '3.0.0', push: false, dryRun: false, help: false }, runGit)

      expect(res).toEqual({
        tag: 'v3.0.0',
        previousTag: null,
        commit: 'abcdef1234567890',
        subject: 'feat(deploy): migrate to k8s',
        commitsSincePrevious: null,
        pushed: false,
        dryRun: false,
      })
      expect(calls).toContainEqual(['tag', '-a', 'v3.0.0', '-m', 'Release v3.0.0'])
      expect(calls).not.toContainEqual(['push', 'origin', 'refs/tags/v3.0.0'])
    })

    it('infers minor/patch with auto target, ignores prerelease tags, and pushes refspec', () => {
      const { calls, runGit } = createMockGit({
        'tag --list v*.*.*': ok('v3.0.0\nv3.1.0-rc.1\n'),
        'rev-parse v3.0.0^{commit}': ok('0000000011111111\n'),
        'log --no-merges --format=%s v3.0.0..HEAD': ok(
          'fix(frontend): font preload\nfeat(records): bulk edit\n',
        ),
        'tag -a v3.1.0 -m Release v3.1.0': ok(''),
        'push origin refs/tags/v3.1.0': ok(''),
      })

      const res = runRelease({ target: 'auto', push: true, dryRun: false, help: false }, runGit)

      expect(res.tag).toBe('v3.1.0')
      expect(res.previousTag).toBe('v3.0.0')
      expect(res.commitsSincePrevious).toBe(2)
      expect(res.pushed).toBe(true)
      expect(calls).toContainEqual(['push', 'origin', 'refs/tags/v3.1.0'])
    })

    it('rolls back local tag if git push fails', () => {
      const { calls, runGit } = createMockGit({
        'push origin refs/tags/v3.0.0': fail('remote rejected'),
      })

      expect(() =>
        runRelease({ target: 'v3.0.0', push: true, dryRun: false, help: false }, runGit),
      ).toThrow(/remote rejected/)

      expect(calls).toContainEqual(['tag', '-a', 'v3.0.0', '-m', 'Release v3.0.0'])
      expect(calls).toContainEqual(['tag', '-d', 'v3.0.0'])
    })

    it('previews against origin/master in --dry-run even from a feature worktree', () => {
      const { calls, runGit } = createMockGit({
        'status --porcelain': ok(' M README.md\n'),
        'rev-parse --abbrev-ref HEAD': ok('feat/tag-releases\n'),
        'tag --list v*.*.*': ok('v3.0.0\n'),
        'rev-parse v3.0.0^{commit}': ok('0000000011111111\n'),
        'log --no-merges --format=%s v3.0.0..origin/master': ok('fix: quick patch\n'),
      })

      const res = runRelease({ target: 'auto', push: true, dryRun: true, help: false }, runGit)

      expect(res.tag).toBe('v3.0.1')
      expect(res.dryRun).toBe(true)
      expect(res.pushed).toBe(false)
      expect(calls.some((c) => c[0] === 'tag' && c[1] === '-a')).toBe(false)
      expect(calls.some((c) => c[0] === 'push')).toBe(false)
    })

    it('rejects missing target, already-tagged commit, dirty tree, non-master, and out-of-sync master', () => {
      expect(() =>
        runRelease(
          { target: null, push: false, dryRun: false, help: false },
          createMockGit().runGit,
        ),
      ).toThrow(/Missing release version/)

      expect(() =>
        runRelease(
          { target: 'patch', push: false, dryRun: false, help: false },
          createMockGit({
            'tag --list v*.*.*': ok('v3.0.0\n'),
            'rev-parse v3.0.0^{commit}': ok('abcdef1234567890\n'),
          }).runGit,
        ),
      ).toThrow(/already tagged as v3\.0\.0/)

      expect(() =>
        runRelease(
          { target: 'v3.0.0', push: false, dryRun: false, help: false },
          createMockGit({ 'status --porcelain': ok(' M README.md\n') }).runGit,
        ),
      ).toThrow(/Working tree is not clean/)

      expect(() =>
        runRelease(
          { target: 'v3.0.0', push: false, dryRun: false, help: false },
          createMockGit({ 'rev-parse --abbrev-ref HEAD': ok('feat/tag-releases\n') }).runGit,
        ),
      ).toThrow(/Releases must be cut from master/)

      expect(() =>
        runRelease(
          { target: 'v3.0.0', push: false, dryRun: false, help: false },
          createMockGit({ 'rev-parse origin/master': ok('1111111122222222\n') }).runGit,
        ),
      ).toThrow(/does not match origin\/master/)
    })
  })
})

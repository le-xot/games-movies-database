import { describe, expect, it } from 'bun:test'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  allTargets,
  classifyChangedFiles,
  formatHuman,
  getChangedFiles,
  parseArgs,
  parseDetectOutputs,
  parseDotEnv,
  planChecks,
  runDbDriftCheck,
  type CheckSpec,
  type VerifyReport,
} from '../verify'

const REPO_ROOT = resolve(import.meta.dir, '../..')

describe('scripts/verify', () => {
  describe('parseArgs', () => {
    it('parses defaults when no args are given', () => {
      expect(parseArgs([])).toEqual({
        affected: false,
        json: false,
        help: false,
      })
    })

    it('parses --affected, --json and --base flags', () => {
      expect(parseArgs(['--affected', '--json', '--base', 'origin/master'])).toEqual({
        affected: true,
        json: true,
        base: 'origin/master',
        help: false,
      })
      expect(parseArgs(['--base=HEAD~2', '-h'])).toEqual({
        affected: false,
        json: false,
        base: 'HEAD~2',
        help: true,
      })
    })

    it('rejects unknown options and missing --base value', () => {
      expect(() => parseArgs(['--unknown'])).toThrow('Unknown option: --unknown')
      expect(() => parseArgs(['--base'])).toThrow('Option --base requires a git ref argument')
      expect(() => parseArgs(['--base='])).toThrow('Option --base requires a git ref argument')
    })
  })

  describe('parseDetectOutputs', () => {
    it('parses detect-changes key=value lines and marks docs/lint flags', () => {
      const stdout = [
        'infra=false',
        'migrations=false',
        'backend=true',
        'frontend=false',
        'scripts=false',
        'typecheck_frontend=true',
      ].join('\n')

      expect(
        parseDetectOutputs(stdout, ['backend/src/main.ts', 'docs/api.md', '.oxlintrc.json']),
      ).toEqual({
        infra: false,
        migrations: false,
        backend: true,
        frontend: false,
        scripts: false,
        typecheck_frontend: true,
        docs: true,
        docsApi: true,
        lintConfig: true,
      })
    })

    it('marks docs=true when .agents/skills/ changes', () => {
      expect(parseDetectOutputs('', ['.agents/skills/verify-gmd/SKILL.md']).docs).toBe(true)
    })
  })

  describe('parseDotEnv', () => {
    it('parses key-value lines, ignores comments, and strips quotes', () => {
      const parsed = parseDotEnv(`
# comment
APP_PORT=3000
JWT_SECRET="super-secret"
SINGLE='value'
`)
      expect(parsed).toEqual({
        APP_PORT: '3000',
        JWT_SECRET: 'super-secret',
        SINGLE: 'value',
      })
    })
  })

  describe('planChecks', () => {
    it('plans all checks in full mode', () => {
      const names = planChecks(allTargets(), 'full').map((c) => c.name)
      expect(names).toEqual([
        'lint',
        'format',
        'typecheck:backend',
        'typecheck:frontend',
        'typecheck:scripts',
        'test:contract',
        'test:database',
        'test:backend',
        'test:frontend',
        'test:doc-drift',
        'test:k8s',
        'test:scripts',
        'db:drift',
      ])
    })

    it('returns empty plan in affected mode when nothing changed', () => {
      expect(planChecks(allTargets(), 'affected', false)).toEqual([])
    })

    it('plans api-doc parity when only docs/api.md changed', () => {
      const targets = parseDetectOutputs('', ['docs/api.md'])
      const names = planChecks(targets, 'affected', true).map((c) => c.name)
      expect(names).toEqual(['format', 'test:api-doc-parity', 'test:doc-drift'])
    })

    it('plans lint and script checks when only .oxlintrc.json changed', () => {
      const targets = classifyChangedFiles(['.oxlintrc.json'], REPO_ROOT)
      const names = planChecks(targets, 'affected', true).map((c) => c.name)
      expect(names).toEqual([
        'lint',
        'format',
        'typecheck:scripts',
        'test:doc-drift',
        'test:k8s',
        'test:scripts',
      ])
    })

    it('plans frontend checks without bash script tests when only frontend changed', () => {
      const targets = classifyChangedFiles(['frontend/src/app.vue'], REPO_ROOT)
      const names = planChecks(targets, 'affected', true).map((c) => c.name)
      expect(names).toEqual([
        'lint',
        'format',
        'typecheck:frontend',
        'test:frontend',
        'test:doc-drift',
      ])
    })

    it('includes db:drift and test:database when database changed', () => {
      const targets = classifyChangedFiles(['database/src/schema/records.ts'], REPO_ROOT)
      const names = planChecks(targets, 'affected', true).map((c) => c.name)
      expect(names).toContain('test:contract')
      expect(names).toContain('test:database')
      expect(names).toContain('db:drift')
      expect(names).toContain('typecheck:frontend')
      expect(names).not.toContain('test:frontend')
      expect(names).not.toContain('test:scripts')
    })

    it('includes test:contract when contract changed', () => {
      const targets = classifyChangedFiles(['contract/src/enums.ts'], REPO_ROOT)
      const names = planChecks(targets, 'affected', true).map((c) => c.name)
      expect(names).toContain('test:contract')
    })

    it('plans test:k8s when deploy/kubernetes manifests change', () => {
      const targets = classifyChangedFiles(['deploy/kubernetes/backend.yaml'], REPO_ROOT)
      const names = planChecks(targets, 'affected', true).map((c) => c.name)
      expect(names).toEqual(['format', 'test:doc-drift', 'test:k8s'])
    })
  })

  describe('getChangedFiles & invalid --base', () => {
    it('reports ok=false on an invalid git ref instead of returning an empty pass', () => {
      const res = getChangedFiles('definitely-does-not-exist-ref', REPO_ROOT)
      expect(res.ok).toBe(false)
      expect(res.files).toEqual([])
    })

    it('exits with code 2 when CLI is called with an invalid --base', () => {
      const res = Bun.spawnSync(
        ['bun', 'scripts/verify.ts', '--affected', '--base', 'definitely-does-not-exist-ref'],
        {
          cwd: REPO_ROOT,
          stdout: 'pipe',
          stderr: 'pipe',
        },
      )
      expect(res.exitCode).toBe(2)
      expect(res.stderr.toString('utf8')).toContain('Invalid --base git ref')
    })
  })

  describe('runDbDriftCheck', () => {
    const driftSpec: CheckSpec = {
      name: 'db:drift',
      command: ['drizzle-kit', 'generate', '--name', 'verify-drift-check'],
      hint: 'Run `bun db:generate` and commit the new migration.',
      kind: 'db-drift',
    }

    it('runs in an isolated temp copy, detects drift, and leaves real migrations untouched', () => {
      const fixtureDir = mkdtempSync(join(tmpdir(), 'verify-drift-fixture-'))
      try {
        const realMigrations = join(fixtureDir, 'migrations')
        mkdirSync(join(realMigrations, 'meta'), { recursive: true })
        const originalJournal = '{"entries":[]}\n'
        writeFileSync(join(realMigrations, 'meta/_journal.json'), originalJournal)
        writeFileSync(join(realMigrations, '0000_init.sql'), 'SELECT 1;\n')

        const result = runDbDriftCheck(driftSpec, {
          rootDir: REPO_ROOT,
          migrationsDir: realMigrations,
          drizzleBin: 'fake-drizzle-kit',
          runner: (_cmd, opts) => {
            const tempOut = join(opts.cwd, 'migrations')
            writeFileSync(join(tempOut, '0001_verify-drift-check.sql'), 'ALTER TABLE x ADD y int;')
            writeFileSync(join(tempOut, 'meta/_journal.json'), '{"entries":[{"idx":1}]}\n')
            return { exitCode: 0, stdout: '1 migration generated', stderr: '' }
          },
        })

        expect(result.ok).toBe(false)
        expect(result.summary).toContain('Detected schema drift')
        expect(result.hint).toContain('bun db:generate')
        expect(existsSync(join(realMigrations, '0001_verify-drift-check.sql'))).toBe(false)
        expect(readFileSync(join(realMigrations, 'meta/_journal.json'), 'utf8')).toBe(
          originalJournal,
        )
      } finally {
        rmSync(fixtureDir, { recursive: true, force: true })
      }
    })

    it('fails when drizzle-kit exits 0 without confirming No schema changes', () => {
      const fixtureDir = mkdtempSync(join(tmpdir(), 'verify-drift-silent-err-'))
      try {
        const realMigrations = join(fixtureDir, 'migrations')
        mkdirSync(join(realMigrations, 'meta'), { recursive: true })
        writeFileSync(join(realMigrations, 'meta/_journal.json'), '{"entries":[]}\n')

        const result = runDbDriftCheck(driftSpec, {
          rootDir: REPO_ROOT,
          migrationsDir: realMigrations,
          drizzleBin: 'fake-drizzle-kit',
          runner: () => ({
            exitCode: 0,
            stdout: 'ENOENT: no such file or directory\n}',
            stderr: '',
          }),
        })

        expect(result.ok).toBe(false)
        expect(result.hint).toContain('drizzle-kit failed')
      } finally {
        rmSync(fixtureDir, { recursive: true, force: true })
      }
    })

    it('detects real schema drift with workspace drizzle-kit when the latest migration is missing', () => {
      const fixtureDir = mkdtempSync(join(tmpdir(), 'verify-drift-real-'))
      try {
        const tempMigrations = join(fixtureDir, 'migrations')
        cpSync(resolve(REPO_ROOT, 'database/migrations'), tempMigrations, { recursive: true })

        const journalPath = join(tempMigrations, 'meta/_journal.json')
        const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
          entries: { idx: number; tag: string }[]
        }
        const canonicalize = (value: unknown): unknown => {
          if (Array.isArray(value)) return value.map(canonicalize)
          if (value && typeof value === 'object') {
            return Object.fromEntries(
              Object.entries(value as Record<string, unknown>)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([key, entry]) => [key, canonicalize(entry)]),
            )
          }
          return value
        }
        const readSnapshotSchema = (idx: number) => {
          const snapshotIdx = String(idx).padStart(4, '0')
          const raw = JSON.parse(
            readFileSync(join(tempMigrations, 'meta', `${snapshotIdx}_snapshot.json`), 'utf8'),
          ) as Record<string, unknown>
          const { id: _id, prevId: _prevId, ...rest } = raw
          return JSON.stringify(canonicalize(rest))
        }
        const dropEntryFiles = (entry: { idx: number; tag: string }) => {
          rmSync(join(tempMigrations, `${entry.tag}.sql`), { force: true })
          const snapshotIdx = String(entry.idx).padStart(4, '0')
          rmSync(join(tempMigrations, 'meta', `${snapshotIdx}_snapshot.json`), { force: true })
        }

        let removed = journal.entries.pop()
        expect(removed).toBeDefined()
        // Custom SQL-only migrations leave the Drizzle schema snapshot unchanged; peel them off too.
        while (
          removed &&
          journal.entries.length > 0 &&
          readSnapshotSchema(removed.idx) === readSnapshotSchema(journal.entries.at(-1)!.idx)
        ) {
          dropEntryFiles(removed)
          removed = journal.entries.pop()
        }
        expect(removed).toBeDefined()
        writeFileSync(journalPath, `${JSON.stringify(journal, null, 2)}\n`)
        dropEntryFiles(removed!)

        const result = runDbDriftCheck(driftSpec, {
          rootDir: REPO_ROOT,
          migrationsDir: tempMigrations,
        })

        expect(result.ok).toBe(false)
        expect(result.summary).toContain('Detected schema drift')
        expect(result.hint).toContain('bun db:generate')
      } finally {
        rmSync(fixtureDir, { recursive: true, force: true })
      }
    })

    it('reports tool error separately from schema drift when drizzle-kit exits non-zero', () => {
      const fixtureDir = mkdtempSync(join(tmpdir(), 'verify-drift-err-'))
      try {
        const realMigrations = join(fixtureDir, 'migrations')
        mkdirSync(join(realMigrations, 'meta'), { recursive: true })
        writeFileSync(join(realMigrations, 'meta/_journal.json'), '{"entries":[]}\n')

        const result = runDbDriftCheck(driftSpec, {
          rootDir: REPO_ROOT,
          migrationsDir: realMigrations,
          drizzleBin: 'fake-drizzle-kit',
          runner: () => ({
            exitCode: 1,
            stdout: '',
            stderr: 'SyntaxError: Unexpected token in schema.ts',
          }),
        })

        expect(result.ok).toBe(false)
        expect(result.summary).toContain('SyntaxError')
        expect(result.hint).toContain('drizzle-kit failed')
      } finally {
        rmSync(fixtureDir, { recursive: true, force: true })
      }
    })
  })

  describe('formatHuman', () => {
    it('formats passing and failing checks with hints', () => {
      const report: VerifyReport = {
        ok: false,
        mode: 'affected',
        base: 'master',
        changedFiles: ['scripts/verify.ts'],
        targets: allTargets(),
        totalDurationMs: 420,
        checks: [
          {
            name: 'lint',
            ok: true,
            durationMs: 120,
            command: 'bun lint',
            summary: 'ok',
          },
          {
            name: 'format',
            ok: false,
            durationMs: 300,
            command: 'bun format:check',
            summary: 'scripts/verify.ts needs formatting',
            hint: 'Run `bun format` to auto-format files.',
          },
        ],
      }

      const output = formatHuman(report)
      expect(output).toContain('[PASS] lint (120ms)')
      expect(output).toContain('[FAIL] format (300ms)')
      expect(output).toContain('hint: Run `bun format` to auto-format files.')
      expect(output).toContain('Result: FAILED in 420ms')
    })
  })
})

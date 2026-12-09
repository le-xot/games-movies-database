import { describe, expect, it } from 'bun:test'
import {
  allTargets,
  formatHuman,
  parseArgs,
  parseDetectOutputs,
  parseDotEnv,
  planChecks,
  type VerifyReport,
} from '../verify'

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
    it('parses detect-changes key=value lines and marks docs changes', () => {
      const stdout = [
        'infra=false',
        'migrations=false',
        'backend=true',
        'frontend=false',
        'scripts=false',
        'typecheck_frontend=true',
      ].join('\n')

      expect(parseDetectOutputs(stdout, ['backend/src/main.ts', 'docs/api.md'])).toEqual({
        infra: false,
        migrations: false,
        backend: true,
        frontend: false,
        scripts: false,
        typecheck_frontend: true,
        docs: true,
      })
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
        'test:database',
        'test:backend',
        'test:frontend',
        'test:scripts',
        'db:drift',
      ])
    })

    it('returns empty plan in affected mode when nothing changed', () => {
      expect(planChecks(allTargets(), 'affected', false)).toEqual([])
    })

    it('plans only format and script/doc checks for docs-only changes', () => {
      const targets = parseDetectOutputs('', ['AGENTS.md', 'docs/api.md'])
      const names = planChecks(targets, 'affected', true).map((c) => c.name)
      expect(names).toEqual(['format', 'test:scripts'])
    })

    it('plans frontend checks without backend/db checks when only frontend changed', () => {
      const targets = parseDetectOutputs(
        'backend=false\nmigrations=false\nfrontend=true\ntypecheck_frontend=true\nscripts=false',
        ['frontend/src/app.vue'],
      )
      const names = planChecks(targets, 'affected', true).map((c) => c.name)
      expect(names).toEqual([
        'lint',
        'format',
        'typecheck:frontend',
        'test:frontend',
        'test:scripts',
      ])
    })

    it('includes db:drift and test:database when database changed', () => {
      const targets = parseDetectOutputs(
        'backend=true\nmigrations=true\nfrontend=false\ntypecheck_frontend=true\nscripts=false',
        ['database/src/schema/records.ts'],
      )
      const names = planChecks(targets, 'affected', true).map((c) => c.name)
      expect(names).toContain('test:database')
      expect(names).toContain('db:drift')
      expect(names).toContain('typecheck:frontend')
      expect(names).not.toContain('test:frontend')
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

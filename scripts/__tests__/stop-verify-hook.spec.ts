import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  evaluateStopHook,
  MAX_STOP_RETRIES,
  shouldRunStopVerify,
  type StopHookDeps,
} from '../stop-verify-hook'

const REPO_ROOT = resolve(import.meta.dir, '../..')

function makeDeps(overrides?: Partial<StopHookDeps>): StopHookDeps {
  return {
    hasInstalledDeps: () => true,
    hasDirtyWorktree: () => true,
    runAffectedVerify: () => ({
      exitCode: 0,
      stdout: JSON.stringify({ ok: true, checks: [] }),
      stderr: '',
    }),
    ...overrides,
  }
}

describe('scripts/stop-verify-hook', () => {
  it('skips non-normal terminations, active background tasks, and retry limit exhaustion', () => {
    expect(shouldRunStopVerify({ terminationReason: 'USER_CANCELED', fullyIdle: true })).toBe(false)
    expect(shouldRunStopVerify({ terminationReason: 'ERROR', fullyIdle: true })).toBe(false)
    expect(shouldRunStopVerify({ terminationReason: 'NO_TOOL_CALL', fullyIdle: false })).toBe(false)
    expect(
      shouldRunStopVerify({
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        executionNum: MAX_STOP_RETRIES,
      }),
    ).toBe(false)
    expect(
      shouldRunStopVerify({
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        executionNum: 0,
      }),
    ).toBe(true)
  })

  it('allows stop immediately when worktree is clean or deps are not installed', () => {
    let called = false
    const cleanDeps = makeDeps({
      hasDirtyWorktree: () => false,
      runAffectedVerify: () => {
        called = true
        return { exitCode: 1, stdout: '', stderr: '' }
      },
    })
    expect(
      evaluateStopHook({ terminationReason: 'NO_TOOL_CALL', fullyIdle: true }, cleanDeps),
    ).toEqual({})
    expect(called).toBe(false)

    const noDeps = makeDeps({ hasInstalledDeps: () => false })
    expect(
      evaluateStopHook({ terminationReason: 'NO_TOOL_CALL', fullyIdle: true }, noDeps),
    ).toEqual({})
  })

  it('allows stop when verify --affected passes', () => {
    const out = evaluateStopHook(
      { terminationReason: 'NO_TOOL_CALL', fullyIdle: true, executionNum: 0 },
      makeDeps(),
    )
    expect(out).toEqual({})
  })

  it('forces continue with failing check summary and hints when verify --affected fails', () => {
    const deps = makeDeps({
      runAffectedVerify: () => ({
        exitCode: 1,
        stdout: JSON.stringify({
          ok: false,
          checks: [
            { name: 'lint', ok: true, summary: 'ok' },
            {
              name: 'format',
              ok: false,
              summary: 'AGENTS.md needs formatting',
              hint: 'Run `bun format` to auto-format files.',
            },
          ],
        }),
        stderr: '',
      }),
    })

    const out = evaluateStopHook(
      { terminationReason: 'NO_TOOL_CALL', fullyIdle: true, executionNum: 1 },
      deps,
    )
    expect(out.decision).toBe('continue')
    expect(out.reason).toContain('attempt 2/2')
    expect(out.reason).toContain('format: AGENTS.md needs formatting')
    expect(out.reason).toContain('Run `bun format`')
  })

  it('forces continue with stderr summary if verify fails without valid JSON', () => {
    const deps = makeDeps({
      runAffectedVerify: () => ({
        exitCode: 2,
        stdout: '',
        stderr: 'Invalid --base git ref',
      }),
    })

    const out = evaluateStopHook(
      { terminationReason: 'NO_TOOL_CALL', fullyIdle: true, executionNum: 0 },
      deps,
    )
    expect(out.decision).toBe('continue')
    expect(out.reason).toContain('Invalid --base git ref')
  })

  it('fails open when verify times out', () => {
    const deps = makeDeps({
      runAffectedVerify: () => ({
        exitCode: 1,
        stdout: '',
        stderr: '',
        timedOut: true,
      }),
    })

    expect(
      evaluateStopHook(
        { terminationReason: 'NO_TOOL_CALL', fullyIdle: true, executionNum: 0 },
        deps,
      ),
    ).toEqual({})
  })

  it('executes cleanly when invoked via .agents/hooks.json command from .agents/ cwd', () => {
    const hooksConfig = JSON.parse(
      readFileSync(resolve(REPO_ROOT, '.agents/hooks.json'), 'utf8'),
    ) as { 'verify-on-stop': { Stop: { command: string }[] } }
    const command = hooksConfig['verify-on-stop'].Stop[0]?.command ?? ''
    expect(command).toBe('bun ../scripts/stop-verify-hook.ts')

    const res = Bun.spawnSync(['sh', '-c', command], {
      cwd: resolve(REPO_ROOT, '.agents'),
      stdin: new TextEncoder().encode(
        JSON.stringify({ terminationReason: 'USER_CANCELED', fullyIdle: true }),
      ),
      stdout: 'pipe',
      stderr: 'pipe',
    })
    expect(res.exitCode).toBe(0)
    expect(res.stdout.toString('utf8').trim()).toBe('{}')
  })
})

import { describe, expect, it } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  evaluateStopHook,
  extractUserInputText,
  isReadOnlyChildTranscript,
  MAX_STOP_RETRIES,
  resolveTranscriptPath,
  shouldRunStopVerify,
  type StopHookDeps,
} from '../stop-verify-hook'

const REPO_ROOT = resolve(import.meta.dir, '../..')

function makeDeps(overrides?: Partial<StopHookDeps>): StopHookDeps {
  return {
    hasInstalledDeps: () => true,
    hasRepoChanges: () => true,
    readTranscript: () => null,
    runAffectedVerify: () => ({
      exitCode: 0,
      stdout: JSON.stringify({ ok: true, checks: [] }),
      stderr: '',
    }),
    ...overrides,
  }
}

function jsonl(rows: Record<string, unknown>[]): string {
  return rows.map((row) => JSON.stringify(row)).join('\n')
}

function wrapT3UserRequest(inner: string): string {
  return [
    '<USER_REQUEST>',
    '<t3_code_instructions>',
    'Use delegate_task, task_status, childThreadId when delegating.',
    '</t3_code_instructions>',
    '',
    `<user_request>\n${inner}\n</user_request>`,
    '<runtime_info>In case you are asked: gemini-4-neon.</runtime_info>',
    '</USER_REQUEST>',
  ].join('\n')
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

  it('allows stop immediately when repo has no changes or deps are not installed', () => {
    let called = false
    for (const override of [
      { hasRepoChanges: () => false },
      { hasInstalledDeps: () => false },
    ] as Partial<StopHookDeps>[]) {
      const deps = makeDeps({
        ...override,
        runAffectedVerify: () => {
          called = true
          return { exitCode: 1, stdout: '', stderr: '' }
        },
      })
      expect(
        evaluateStopHook({ terminationReason: 'NO_TOOL_CALL', fullyIdle: true }, deps),
      ).toEqual({})
    }
    expect(called).toBe(false)
  })

  it('detects clean, dirty, and committed branch changes in a real git repo', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stop-hook-git-'))
    const cleanEnv: Record<string, string> = {}
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined && !key.startsWith('GIT_')) {
        cleanEnv[key] = value
      }
    }
    const git = (args: string[]) => {
      const res = Bun.spawnSync(['git', ...args], {
        cwd: dir,
        env: cleanEnv,
        stdout: 'pipe',
        stderr: 'pipe',
      })
      if (res.exitCode !== 0) {
        throw new Error(
          `git ${args.join(' ')} failed: ${res.stderr.toString('utf8') || res.stdout.toString('utf8')}`,
        )
      }
    }
    const checkRepoChanges = (): boolean => {
      const res = Bun.spawnSync(
        [
          'bun',
          '-e',
          `import { hasRepoChanges } from './scripts/stop-verify-hook'; process.stdout.write(String(hasRepoChanges(${JSON.stringify(dir)})))`,
        ],
        { cwd: REPO_ROOT, env: cleanEnv, stdout: 'pipe', stderr: 'pipe' },
      )
      if (res.exitCode !== 0) {
        throw new Error(`hasRepoChanges subprocess failed: ${res.stderr.toString('utf8')}`)
      }
      return res.stdout.toString('utf8').trim() === 'true'
    }

    try {
      git(['init', '-b', 'master'])
      writeFileSync(join(dir, 'README.md'), 'hello\n')
      git(['add', 'README.md'])
      git([
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.com',
        'commit',
        '--no-verify',
        '-m',
        'init',
      ])

      expect(checkRepoChanges()).toBe(false)

      writeFileSync(join(dir, 'README.md'), 'hello dirty\n')
      expect(checkRepoChanges()).toBe(true)

      git(['checkout', '-b', 'feat/branch'])
      git(['add', 'README.md'])
      git([
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.com',
        'commit',
        '--no-verify',
        '-m',
        'feature commit',
      ])
      expect(checkRepoChanges()).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('skips verify inside delegated read-only child reviewers in a dirty worktree', () => {
    let verifyCalled = false
    const reviewChildTranscript = jsonl([
      {
        step_index: 0,
        type: 'USER_INPUT',
        content: wrapT3UserRequest(
          '[T3 Code: the agent in T3 thread "parent-uuid" sent this message, not the user.]\n\nAct as the review sub-agent for this task.\nStrictly read-only.',
        ),
      },
    ])
    const humanTranscript = jsonl([
      {
        step_index: 0,
        type: 'USER_INPUT',
        content: wrapT3UserRequest('Fix a bug in stop-verify-hook.ts'),
      },
    ])

    expect(isReadOnlyChildTranscript(reviewChildTranscript)).toBe(true)
    expect(isReadOnlyChildTranscript(humanTranscript)).toBe(false)

    const deps = makeDeps({
      readTranscript: () => reviewChildTranscript,
      runAffectedVerify: () => {
        verifyCalled = true
        return { exitCode: 1, stdout: '', stderr: 'should not run' }
      },
    })

    expect(
      evaluateStopHook(
        {
          terminationReason: 'NO_TOOL_CALL',
          fullyIdle: true,
          workspacePaths: [REPO_ROOT],
          transcriptPath: '/tmp/transcript.jsonl',
        },
        deps,
      ),
    ).toEqual({})
    expect(verifyCalled).toBe(false)
  })

  it('unwraps T3 Code USER_REQUEST envelopes cleanly', () => {
    expect(extractUserInputText(wrapT3UserRequest('Fix stop hook'))).toBe('Fix stop hook')
    expect(
      extractUserInputText(
        '<USER_REQUEST>\nFollow-up question\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\ntime\n</ADDITIONAL_METADATA>',
      ),
    ).toBe('Follow-up question')
  })

  it('allows stop immediately when verify passes or times out (never enforces automatic review)', () => {
    for (const override of [
      {},
      {
        runAffectedVerify: () => ({
          exitCode: 1,
          stdout: '',
          stderr: '',
          timedOut: true,
        }),
      },
    ] as Partial<StopHookDeps>[]) {
      expect(
        evaluateStopHook(
          {
            terminationReason: 'NO_TOOL_CALL',
            fullyIdle: true,
            executionNum: 0,
            workspacePaths: [REPO_ROOT],
          },
          makeDeps(override),
        ),
      ).toEqual({})
    }
  })

  it('forces continue with failing check summary when verify fails', () => {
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
      {
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        executionNum: 1,
        workspacePaths: [REPO_ROOT],
      },
      deps,
    )
    expect(out.decision).toBe('continue')
    expect(out.reason).toContain(`attempt 2/${MAX_STOP_RETRIES}`)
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

  it('prefers sibling transcript_full.jsonl over truncated transcript.jsonl when present', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stop-hook-transcript-'))
    try {
      const compactPath = join(dir, 'transcript.jsonl')
      const fullPath = join(dir, 'transcript_full.jsonl')
      writeFileSync(compactPath, '')
      expect(resolveTranscriptPath(compactPath)).toBe(compactPath)

      writeFileSync(fullPath, '')
      expect(resolveTranscriptPath(compactPath)).toBe(fullPath)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('executes cleanly when invoked via .agents/hooks.json command from .agents/ cwd', () => {
    const hooksConfig = JSON.parse(
      readFileSync(resolve(REPO_ROOT, '.agents/hooks.json'), 'utf8'),
    ) as { 'verify-on-stop': { Stop: { command: string; timeout: number }[] } }
    const handler = hooksConfig['verify-on-stop'].Stop[0]
    expect(handler?.command).toBe('bun ../scripts/stop-verify-hook.ts')
    expect(handler?.timeout).toBe(45)

    const res = Bun.spawnSync(['sh', '-c', handler?.command ?? ''], {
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

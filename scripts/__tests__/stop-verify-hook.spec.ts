import { describe, expect, it } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  analyzeTranscript,
  evaluateStopHook,
  extractReviewDelegateModel,
  extractReviewDelegateModels,
  extractUserInputText,
  isDelegateWakeupInput,
  isMutatingShellCommand,
  MAX_REVIEW_ROUNDS,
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

function makeReviewToolCall(
  model: string,
  options?: {
    providerInstanceId?: string
    driverKind?: string
    role?: string
    direct?: boolean
    rawArgs?: boolean
  },
): { name: string; args: Record<string, unknown> } {
  const payload = {
    role: options?.role ?? 'review',
    mode: 'async',
    target: {
      ...(options?.providerInstanceId !== undefined
        ? { providerInstanceId: options.providerInstanceId }
        : { providerInstanceId: 'antigravity' }),
      ...(options?.driverKind !== undefined ? { driverKind: options.driverKind } : {}),
      model,
    },
    task: 'Read-only review of diff',
  }

  if (options?.direct) {
    return {
      name: 'mcp_t3-code_delegate_task',
      args: options.rawArgs
        ? { role: payload.role, target: payload.target, task: payload.task }
        : {
            role: JSON.stringify(payload.role),
            target: JSON.stringify(payload.target),
            task: JSON.stringify(payload.task),
          },
    }
  }

  return {
    name: 'mcp_t3-code_tool_call',
    args: options?.rawArgs
      ? { name: 'delegate_task', arguments: payload }
      : {
          name: JSON.stringify('delegate_task'),
          arguments: JSON.stringify(payload),
        },
  }
}

function makeDelegateOkResult(stepIndex: number, taskId: string): Record<string, unknown> {
  return {
    step_index: stepIndex,
    type: 'GENERIC',
    status: 'DONE',
    content: `Created At: 2026-12-11T01:55:12+05:00\nCompleted At: 2026-12-11T01:55:15+05:00\n{"taskId":"${taskId}","childThreadId":"thread:${taskId}"}`,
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

  it('allows stop immediately when repo has no changes', () => {
    let called = false
    const cleanDeps = makeDeps({
      hasRepoChanges: () => false,
      runAffectedVerify: () => {
        called = true
        return { exitCode: 1, stdout: '', stderr: '' }
      },
    })
    expect(
      evaluateStopHook({ terminationReason: 'NO_TOOL_CALL', fullyIdle: true }, cleanDeps),
    ).toEqual({})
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

      // Dirty worktree on master
      writeFileSync(join(dir, 'README.md'), 'hello dirty\n')
      expect(checkRepoChanges()).toBe(true)

      // Committed change on feature branch (clean worktree, ahead of master)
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

  it('allows stop immediately for read-only conversations and delegated child reviewers in a dirty worktree', () => {
    let verifyCalled = false
    const childTranscript = jsonl([
      {
        step_index: 0,
        type: 'USER_INPUT',
        content: wrapT3UserRequest(
          '[T3 Code: the agent in T3 thread "parent-uuid" sent this message, not the user.]\n\nAct as the review sub-agent for this task.\nread-only: не редактируй файлы, не коммить, не запускай субагентов.',
        ),
      },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          { name: 'read_file', args: { Path: JSON.stringify(join(REPO_ROOT, 'AGENTS.md')) } },
          {
            name: 'run_command',
            args: {
              CommandLine: JSON.stringify(
                'rg -n "writeFileSync|Bun\\.write" scripts/ && git log --patch -n 1 && git diff>/dev/null && echo hi > /tmp/scratch.txt',
              ),
            },
          },
        ],
      },
      { step_index: 2, type: 'GENERIC', status: 'DONE', content: 'file content' },
      { step_index: 3, type: 'GENERIC', status: 'DONE', content: 'Command exited with code 0.' },
    ])

    const childAnalysis = analyzeTranscript(childTranscript, REPO_ROOT)
    expect(childAnalysis.isDelegatedChild).toBe(true)
    expect(childAnalysis.isReadOnlyChild).toBe(true)

    const deps = makeDeps({
      readTranscript: () => childTranscript,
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

  it('never triggers delegate review gate inside a delegated implementation child thread', () => {
    const childTranscript = jsonl([
      {
        step_index: 0,
        type: 'USER_INPUT',
        content: wrapT3UserRequest(
          '[T3 Code: the agent in T3 thread "parent-1" sent this message, not the user.]\nImplement helper',
        ),
      },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          { name: 'edit_file', args: { Path: JSON.stringify(join(REPO_ROOT, 'AGENTS.md')) } },
        ],
      },
      { step_index: 2, type: 'GENERIC', status: 'DONE', content: 'Applied 1 edit' },
    ])

    const out = evaluateStopHook(
      {
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        workspacePaths: [REPO_ROOT],
        transcriptPath: '/tmp/transcript.jsonl',
      },
      makeDeps({ readTranscript: () => childTranscript }),
    )
    expect(out).toEqual({})
  })

  it('ignores writes to artifactDirectoryPath as non-workspace mutations', () => {
    const artifactDir = '/tmp/antigravity/brain/conv-1'
    const transcript = jsonl([
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          { name: 'write_file', args: { Path: JSON.stringify(join(artifactDir, 'report.md')) } },
        ],
      },
      { step_index: 2, type: 'GENERIC', status: 'DONE', content: 'Created file.' },
    ])

    const analysis = analyzeTranscript(transcript, REPO_ROOT, artifactDir)
    expect(analysis.lastMutationStep).toBeNull()
  })

  it('correctly unwraps real T3 Code USER_REQUEST envelopes vs delegate completion wakeups', () => {
    const humanWithToolMention = wrapT3UserRequest(
      'Update delegate_task and task_status handling in stop-verify-hook.ts',
    )
    expect(extractUserInputText(humanWithToolMention)).toBe(
      'Update delegate_task and task_status handling in stop-verify-hook.ts',
    )
    expect(isDelegateWakeupInput(humanWithToolMention)).toBe(false)

    const followUpWithoutInstructions =
      '<USER_REQUEST>\nОн же не будет ревью после каждой строчки запускать?\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\ntime\n</ADDITIONAL_METADATA>'
    expect(extractUserInputText(followUpWithoutInstructions)).toBe(
      'Он же не будет ревью после каждой строчки запускать?',
    )
    expect(isDelegateWakeupInput(followUpWithoutInstructions)).toBe(false)

    const realWakeup = wrapT3UserRequest(
      'Delegated task node:delegated-task:abc in child thread thread:delegated-task:abc [completed]:\nRequested model gemini-4-neon.',
    )
    expect(isDelegateWakeupInput(realWakeup)).toBe(true)

    const quotedWakeupInHumanPrompt = wrapT3UserRequest(
      'Please inspect why this line failed:\nDelegated task node:abc in child thread thread:abc [completed]:',
    )
    expect(isDelegateWakeupInput(quotedWakeupInHumanPrompt)).toBe(false)

    expect(
      isDelegateWakeupInput(
        'Mandatory review gate (attempt 1/4): before finishing work, launch fresh read-only review instances...',
      ),
    ).toBe(true)
    expect(isDelegateWakeupInput('bun run verify --affected failed (attempt 1/4).')).toBe(true)
    expect(isDelegateWakeupInput('Any synthetic system message', 'SYSTEM')).toBe(true)
  })

  it('forces continue with failing check summary before requesting review when verify fails', () => {
    const transcript = jsonl([
      { step_index: 0, type: 'USER_INPUT', content: wrapT3UserRequest('Fix bug') },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          { name: 'edit_file', args: { Path: JSON.stringify(join(REPO_ROOT, 'AGENTS.md')) } },
        ],
      },
      { step_index: 2, type: 'GENERIC', status: 'DONE', content: 'Applied 1 edit' },
    ])

    const deps = makeDeps({
      readTranscript: () => transcript,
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
        transcriptPath: '/tmp/transcript.jsonl',
      },
      deps,
    )
    expect(out.decision).toBe('continue')
    expect(out.reason).toContain(`attempt 2/${MAX_STOP_RETRIES}`)
    expect(out.reason).toContain('format: AGENTS.md needs formatting')
    expect(out.reason).toContain('Run `bun format`')
    expect(out.reason).not.toContain('Mandatory review gate')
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

  it('enforces Carbon and Neon review gate after verify passes (and even if verify times out or deps are missing)', () => {
    const transcript = jsonl([
      { step_index: 0, type: 'USER_INPUT', content: wrapT3UserRequest('Update config') },
      {
        step_index: 2,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          { name: 'edit_file', args: { Path: JSON.stringify(join(REPO_ROOT, 'AGENTS.md')) } },
        ],
      },
      { step_index: 3, type: 'GENERIC', status: 'DONE', content: 'Applied 1 edit' },
    ])

    for (const override of [
      {},
      { hasInstalledDeps: () => false },
      {
        runAffectedVerify: () => ({
          exitCode: 1,
          stdout: '',
          stderr: '',
          timedOut: true,
        }),
      },
    ] as Partial<StopHookDeps>[]) {
      const out = evaluateStopHook(
        {
          terminationReason: 'NO_TOOL_CALL',
          fullyIdle: true,
          executionNum: 0,
          workspacePaths: [REPO_ROOT],
          transcriptPath: '/tmp/transcript.jsonl',
        },
        makeDeps({ readTranscript: () => transcript, ...override }),
      )

      expect(out.decision).toBe('continue')
      expect(out.reason).toContain('Mandatory review gate')
      expect(out.reason).toContain('gemini-4-carbon')
      expect(out.reason).toContain('gemini-4-neon')
    }
  })

  it('tracks write-capable subagents, workflows, and acp-mcp-call implementation delegations while ignoring isolated worktrees', () => {
    const implTranscript = jsonl([
      { step_index: 0, type: 'USER_INPUT', content: wrapT3UserRequest('Refactor module') },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          makeReviewToolCall('gemini-4-neon', { role: 'implementation', rawArgs: true }),
        ],
      },
      makeDelegateOkResult(2, 'impl-1'),
    ])
    expect(analyzeTranscript(implTranscript, REPO_ROOT).lastMutationStep).toBe(1)

    const acpImplTranscript = jsonl([
      { step_index: 0, type: 'USER_INPUT', content: wrapT3UserRequest('Implement via ACP') },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          {
            name: 'run_command',
            args: {
              CommandLine: JSON.stringify(
                `acp-mcp-call delegate_task '{"role":"implementation","target":{"providerInstanceId":"antigravity","model":"gemini-4-neon"},"task":"edit"}'`,
              ),
            },
          },
        ],
      },
      makeDelegateOkResult(2, 'acp-impl-1'),
    ])
    expect(analyzeTranscript(acpImplTranscript, REPO_ROOT).lastMutationStep).toBe(1)

    const subagentInherit = jsonl([
      { step_index: 0, type: 'USER_INPUT', content: wrapT3UserRequest('Delegate') },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          { name: 'invoke_subagent', args: { TypeName: '"self"', Workspace: '"inherit"' } },
        ],
      },
      { step_index: 2, type: 'GENERIC', status: 'DONE', content: 'ok' },
    ])
    expect(analyzeTranscript(subagentInherit, REPO_ROOT).lastMutationStep).toBe(1)

    const workflowRun = jsonl([
      { step_index: 0, type: 'USER_INPUT', content: wrapT3UserRequest('Run workflow') },
      { step_index: 1, type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'run_workflow', args: {} }] },
      { step_index: 2, type: 'GENERIC', status: 'DONE', content: 'ok' },
    ])
    expect(analyzeTranscript(workflowRun, REPO_ROOT).lastMutationStep).toBe(1)

    const isolatedSubagentAndWorktreeDelegate = jsonl([
      { step_index: 0, type: 'USER_INPUT', content: wrapT3UserRequest('Isolated work') },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          { name: 'invoke_subagent', args: { TypeName: '"self"', Workspace: '"branch"' } },
          { name: 'invoke_subagent', args: { TypeName: '"research"', Workspace: '"inherit"' } },
          {
            name: 'mcp_t3-code_tool_call',
            args: {
              name: '"delegate_task"',
              arguments: JSON.stringify({
                role: 'implementation',
                isolation: 'worktree',
                target: { providerInstanceId: 'antigravity', model: 'gemini-4-neon' },
              }),
            },
          },
        ],
      },
      { step_index: 2, type: 'GENERIC', status: 'DONE', content: 'ok' },
      { step_index: 3, type: 'GENERIC', status: 'DONE', content: 'ok' },
      makeDelegateOkResult(4, 'wt-1'),
    ])
    expect(
      analyzeTranscript(isolatedSubagentAndWorktreeDelegate, REPO_ROOT).lastMutationStep,
    ).toBeNull()
  })

  it('records partial shell mutations (e.g. bun lint:fix exiting 1) and exit-0 mutations mentioning "error": in output', () => {
    const transcript = jsonl([
      { step_index: 0, type: 'USER_INPUT', content: wrapT3UserRequest('Fix lint') },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          { name: 'run_command', args: { CommandLine: JSON.stringify('bun lint:fix') } },
        ],
      },
      { step_index: 2, type: 'GENERIC', status: 'DONE', content: 'Command exited with code 1.' },
      {
        step_index: 3,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          {
            name: 'edit_file',
            args: { Path: JSON.stringify(join(REPO_ROOT, 'scripts/stop-verify-hook.ts')) },
          },
        ],
      },
      {
        step_index: 4,
        type: 'GENERIC',
        status: 'DONE',
        content: 'Applied edit with "error": null and Command exited with code 1 in test fixture',
      },
    ])

    const analysis = analyzeTranscript(transcript, REPO_ROOT)
    expect(analysis.lastMutationStep).toBe(3)
  })

  it('reports only the missing reviewer model when only one of Carbon/Neon was launched', () => {
    const transcript = jsonl([
      { step_index: 0, type: 'USER_INPUT', content: wrapT3UserRequest('Edit file') },
      {
        step_index: 2,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          { name: 'edit_file', args: { Path: JSON.stringify(join(REPO_ROOT, 'AGENTS.md')) } },
        ],
      },
      { step_index: 3, type: 'GENERIC', status: 'DONE', content: 'Applied 1 edit' },
      {
        step_index: 4,
        type: 'PLANNER_RESPONSE',
        tool_calls: [makeReviewToolCall('gemini-4-carbon', { rawArgs: true })],
      },
      makeDelegateOkResult(5, 't1'),
    ])

    const out = evaluateStopHook(
      {
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        workspacePaths: [REPO_ROOT],
        transcriptPath: '/tmp/transcript.jsonl',
      },
      makeDeps({ readTranscript: () => transcript }),
    )

    expect(out.decision).toBe('continue')
    expect(out.reason).toContain('for: gemini-4-neon.')
  })

  it('allows stop once both Carbon and Neon fresh review instances ran after last edit (including after git commit/push and failed edit)', () => {
    const transcript = jsonl([
      { step_index: 0, type: 'USER_INPUT', content: wrapT3UserRequest('Edit file') },
      {
        step_index: 2,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          { name: 'edit_file', args: { Path: JSON.stringify(join(REPO_ROOT, 'AGENTS.md')) } },
        ],
      },
      { step_index: 3, type: 'GENERIC', status: 'DONE', content: 'Applied 1 edit' },
      {
        step_index: 5,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          makeReviewToolCall('gemini-4-carbon', { rawArgs: true }),
          makeReviewToolCall('gemini-4-neon', { direct: true }),
        ],
      },
      makeDelegateOkResult(6, 't1'),
      makeDelegateOkResult(7, 't2'),
      {
        step_index: 9,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          {
            name: 'run_command',
            args: {
              CommandLine: JSON.stringify('git add -A && git commit -m "fix rm/touch" && git push'),
            },
          },
          { name: 'edit_file', args: { Path: JSON.stringify(join(REPO_ROOT, 'AGENTS.md')) } },
        ],
      },
      { step_index: 10, type: 'GENERIC', status: 'DONE', content: 'Command exited with code 0.' },
      { step_index: 11, type: 'GENERIC', status: 'ERROR', content: 'Target not found' },
    ])

    const out = evaluateStopHook(
      {
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        workspacePaths: [REPO_ROOT],
        transcriptPath: '/tmp/transcript.jsonl',
      },
      makeDeps({ readTranscript: () => transcript }),
    )

    expect(out).toEqual({})
  })

  it('rejects pre-mutation, same-step, non-review, wrong-provider, canceled, and failed review calls without consuming rounds', () => {
    const transcript = jsonl([
      { step_index: 0, type: 'USER_INPUT', content: wrapT3UserRequest('Edit file') },
      // Pre-mutation reviews must not consume reviewRoundsSinceLastUserPrompt
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        tool_calls: [makeReviewToolCall('gemini-4-carbon'), makeReviewToolCall('gemini-4-neon')],
      },
      makeDelegateOkResult(2, 'pre-1'),
      makeDelegateOkResult(3, 'pre-2'),
      // Same-step reviews (ordered BEFORE edit_file) must not count or consume rounds
      {
        step_index: 4,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          makeReviewToolCall('gemini-4-carbon'),
          makeReviewToolCall('gemini-4-neon'),
          { name: 'edit_file', args: { Path: JSON.stringify(join(REPO_ROOT, 'AGENTS.md')) } },
        ],
      },
      makeDelegateOkResult(5, 'same-1'),
      makeDelegateOkResult(6, 'same-2'),
      { step_index: 7, type: 'GENERIC', status: 'DONE', content: 'Applied 1 edit' },
      // Invalid post-mutation attempts
      {
        step_index: 8,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          makeReviewToolCall('gemini-4-carbon', { role: 'implementation' }),
          makeReviewToolCall('gemini-4-neon', { providerInstanceId: 'opencode' }),
          makeReviewToolCall('gemini-4-carbon', {
            providerInstanceId: '',
            driverKind: 'opencode',
          }),
          makeReviewToolCall('gemini-4-neon'),
          makeReviewToolCall('gemini-4-carbon'),
          {
            name: 'mcp_t3-code_tool_call',
            args: {
              name: '"delegate_task"',
              arguments: JSON.stringify({
                role: 'review',
                isolation: 'worktree',
                target: { providerInstanceId: 'antigravity', model: 'gemini-4-carbon' },
              }),
            },
          },
          makeReviewToolCall('gemini-4-neon'),
        ],
      },
      makeDelegateOkResult(9, 'impl'),
      makeDelegateOkResult(10, 'wrong-provider'),
      makeDelegateOkResult(11, 'wrong-driver'),
      { step_index: 12, type: 'GENERIC', status: 'CANCELED', content: 'canceled' },
      { step_index: 13, type: 'GENERIC', status: 'DONE', content: '{"error":"model unavailable"}' },
      makeDelegateOkResult(14, 'worktree-hidden-edits'),
      {
        step_index: 15,
        type: 'GENERIC',
        status: 'DONE',
        content: '{"taskId":null,"error":"Provider unavailable"}',
      },
    ])

    const analysis = analyzeTranscript(transcript, REPO_ROOT)
    expect(analysis.lastMutationStep).toBe(8)
    expect([...analysis.reviewedModelsAfterLastMutation]).toEqual([])
    expect(analysis.reviewRoundsSinceLastUserPrompt).toBe(0)
  })

  it('does not reset MAX_REVIEW_ROUNDS on Stop-hook continuations or double-count re-runs on the same mutation', () => {
    const transcript = jsonl([
      { step_index: 0, type: 'USER_INPUT', content: wrapT3UserRequest('Task 1') },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          { name: 'edit_file', args: { Path: JSON.stringify(join(REPO_ROOT, 'AGENTS.md')) } },
        ],
      },
      { step_index: 2, type: 'GENERIC', status: 'DONE', content: 'Applied 1 edit' },
      // Stop-hook continuation prompt injected when agent forgot review
      {
        step_index: 3,
        type: 'USER_INPUT',
        content: 'Mandatory review gate (attempt 1/4): before finishing work, launch fresh...',
      },
      // Re-launching Carbon + Neon twice on the same mutation step must count as only 1 round
      {
        step_index: 4,
        type: 'PLANNER_RESPONSE',
        tool_calls: [makeReviewToolCall('gemini-4-carbon'), makeReviewToolCall('gemini-4-neon')],
      },
      makeDelegateOkResult(5, 'c-1a'),
      makeDelegateOkResult(6, 'n-1a'),
      {
        step_index: 7,
        type: 'PLANNER_RESPONSE',
        tool_calls: [makeReviewToolCall('gemini-4-carbon'), makeReviewToolCall('gemini-4-neon')],
      },
      makeDelegateOkResult(8, 'c-1b'),
      makeDelegateOkResult(9, 'n-1b'),
      // Edit after Round 1 (should keep round count = 1, NOT reset to 0 from step 3!)
      {
        step_index: 10,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          { name: 'edit_file', args: { Path: JSON.stringify(join(REPO_ROOT, 'AGENTS.md')) } },
        ],
      },
      { step_index: 11, type: 'GENERIC', status: 'DONE', content: 'Applied 1 edit' },
    ])

    const analysis = analyzeTranscript(transcript, REPO_ROOT)
    expect(analysis.reviewRoundsSinceLastUserPrompt).toBe(1)
  })

  it('caps rounds at MAX_REVIEW_ROUNDS, allows read-only follow-up Q&A, and resets only on a new task mutation', () => {
    const rows: Record<string, unknown>[] = [
      { step_index: 0, type: 'USER_INPUT', content: wrapT3UserRequest('Task 1') },
    ]
    let step = 1
    for (let round = 0; round < MAX_REVIEW_ROUNDS; round++) {
      rows.push({
        step_index: step++,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          { name: 'edit_file', args: { Path: JSON.stringify(join(REPO_ROOT, 'AGENTS.md')) } },
        ],
      })
      rows.push({ step_index: step++, type: 'GENERIC', status: 'DONE', content: 'Applied 1 edit' })
      rows.push({
        step_index: step++,
        type: 'PLANNER_RESPONSE',
        tool_calls: [makeReviewToolCall('gemini-4-carbon'), makeReviewToolCall('gemini-4-neon')],
      })
      rows.push(makeDelegateOkResult(step++, `c-${round}`))
      rows.push(makeDelegateOkResult(step++, `n-${round}`))
      rows.push({
        step_index: step++,
        type: 'USER_INPUT',
        content: wrapT3UserRequest(
          `Delegated task node:delegated-task:c-${round} in child thread thread:delegated-task:c-${round} [completed]:\nFindings...`,
        ),
      })
    }
    // Final tweak after MAX_REVIEW_ROUNDS should not trigger a 3rd automatic review loop.
    rows.push({
      step_index: step++,
      type: 'PLANNER_RESPONSE',
      tool_calls: [
        { name: 'edit_file', args: { Path: JSON.stringify(join(REPO_ROOT, 'AGENTS.md')) } },
      ],
    })
    rows.push({ step_index: step++, type: 'GENERIC', status: 'DONE', content: 'Applied 1 edit' })

    const cappedOut = evaluateStopHook(
      {
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        workspacePaths: [REPO_ROOT],
        transcriptPath: '/tmp/transcript.jsonl',
      },
      makeDeps({ readTranscript: () => jsonl(rows) }),
    )
    expect(cappedOut).toEqual({})

    // Pure read-only human follow-up question must NOT eagerly reset rounds and re-block.
    rows.push({
      step_index: step++,
      type: 'USER_INPUT',
      content: wrapT3UserRequest('Explain why you changed stop-verify-hook.ts?'),
    })
    const qaOut = evaluateStopHook(
      {
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        workspacePaths: [REPO_ROOT],
        transcriptPath: '/tmp/transcript.jsonl',
      },
      makeDeps({ readTranscript: () => jsonl(rows) }),
    )
    expect(qaOut).toEqual({})

    // New human task with an actual workspace mutation resets rounds and enforces review again.
    rows.push({
      step_index: step++,
      type: 'USER_INPUT',
      content: wrapT3UserRequest('Now implement Task 2 using delegate_task if needed'),
    })
    rows.push({
      step_index: step++,
      type: 'PLANNER_RESPONSE',
      tool_calls: [
        { name: 'edit_file', args: { Path: JSON.stringify(join(REPO_ROOT, 'AGENTS.md')) } },
      ],
    })
    rows.push({ step_index: step++, type: 'GENERIC', status: 'DONE', content: 'Applied 1 edit' })

    const task2Out = evaluateStopHook(
      {
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        workspacePaths: [REPO_ROOT],
        transcriptPath: '/tmp/transcript.jsonl',
      },
      makeDeps({ readTranscript: () => jsonl(rows) }),
    )
    expect(task2Out.decision).toBe('continue')
    expect(task2Out.reason).toContain('gemini-4-carbon, gemini-4-neon')
  })

  it('classifies shell commands accurately between mutating and read-only', () => {
    expect(isMutatingShellCommand('git diff origin/master...HEAD')).toBe(false)
    expect(isMutatingShellCommand('git status --short 2>&1')).toBe(false)
    expect(isMutatingShellCommand('git diff >/dev/null')).toBe(false)
    expect(isMutatingShellCommand('git diff>/dev/null')).toBe(false)
    expect(isMutatingShellCommand('git diff &>/dev/null')).toBe(false)
    expect(isMutatingShellCommand('git stash list')).toBe(false)
    expect(isMutatingShellCommand('git stash show')).toBe(false)
    expect(isMutatingShellCommand(`sh -c 'git status'`)).toBe(false)
    expect(isMutatingShellCommand('git log --patch -n 1')).toBe(false)
    expect(isMutatingShellCommand('git diff scripts/patch.ts')).toBe(false)
    expect(isMutatingShellCommand('cat docs/patch-notes.md')).toBe(false)
    expect(isMutatingShellCommand('git diff origin/master...fix/touch-scroll')).toBe(false)
    expect(isMutatingShellCommand('rg -n "writeFileSync|Bun\\.write" scripts/')).toBe(false)
    expect(
      isMutatingShellCommand('git add -A && git commit -m "fix rm handling" && git push'),
    ).toBe(false)
    expect(isMutatingShellCommand('bun format:check')).toBe(false)
    expect(isMutatingShellCommand('bun fmt --check')).toBe(false)
    expect(isMutatingShellCommand('bun run verify --affected --json')).toBe(false)
    expect(isMutatingShellCommand('rg "a > b" scripts/ 2>/dev/null')).toBe(false)
    expect(
      isMutatingShellCommand(
        `acp-mcp-call delegate_task '{"role":"review","target":{"providerInstanceId":"antigravity","model":"gemini-4-carbon"}}'`,
      ),
    ).toBe(false)

    expect(isMutatingShellCommand('bun format')).toBe(true)
    expect(isMutatingShellCommand('bun fmt')).toBe(true)
    expect(isMutatingShellCommand('bun format && git diff --check')).toBe(true)
    expect(isMutatingShellCommand('bun lint:fix')).toBe(true)
    expect(isMutatingShellCommand('rm -f foo.ts')).toBe(true)
    expect(isMutatingShellCommand('rm -rf src/ # acp-mcp-call delegate_task')).toBe(true)
    expect(isMutatingShellCommand('(rm -f foo.ts)')).toBe(true)
    expect(isMutatingShellCommand('(cd backend && bun format)')).toBe(true)
    expect(isMutatingShellCommand('bash -c "rm -f foo.ts"')).toBe(true)
    expect(isMutatingShellCommand('git stash')).toBe(true)
    expect(isMutatingShellCommand('git stash push -m "wip"')).toBe(true)
    expect(isMutatingShellCommand('git pull')).toBe(true)
    expect(
      isMutatingShellCommand(`python3 -c "from pathlib import Path; Path('a.ts').write_text('x')"`),
    ).toBe(true)
    expect(isMutatingShellCommand('sudo rm -rf dist')).toBe(true)
    expect(isMutatingShellCommand('echo hi > foo.txt')).toBe(true)
    expect(
      isMutatingShellCommand(
        `echo x > foo.ts && acp-mcp-call delegate_task '{"role":"review","target":{"model":"gemini-4-carbon"}}'`,
      ),
    ).toBe(true)
    expect(isMutatingShellCommand('sed -i "s/a/b/" foo.ts')).toBe(true)
    expect(isMutatingShellCommand('git diff | tee out.txt')).toBe(true)
    expect(isMutatingShellCommand(`bun -e 'Bun.write("a.ts", "x")'`)).toBe(true)
  })

  it('extracts review models from single-quoted, double-quoted, and chained acp-mcp-call CLI fallbacks', () => {
    const singleQuoted = extractReviewDelegateModel({
      name: 'run_command',
      args: {
        CommandLine: JSON.stringify(
          `acp-mcp-call delegate_task '{"role":"review","target":{"providerInstanceId":"antigravity","model":"gemini-4-carbon"},"task":"review"}'`,
        ),
      },
    })
    expect(singleQuoted).toBe('gemini-4-carbon')

    const doubleQuoted = extractReviewDelegateModel({
      name: 'run_command',
      args: {
        CommandLine: JSON.stringify(
          `acp-mcp-call delegate_task "{\\"role\\":\\"review\\",\\"target\\":{\\"providerInstanceId\\":\\"antigravity\\",\\"model\\":\\"gemini-4-neon\\"}}"`,
        ),
      },
    })
    expect(doubleQuoted).toBe('gemini-4-neon')

    const chained = extractReviewDelegateModels({
      name: 'run_command',
      args: {
        CommandLine: JSON.stringify(
          `acp-mcp-call delegate_task '{"role":"review","target":{"providerInstanceId":"antigravity","model":"gemini-4-carbon"}}' && acp-mcp-call delegate_task '{"role":"review","target":{"providerInstanceId":"antigravity","model":"gemini-4-neon"}}'`,
        ),
      },
    })
    expect(chained).toEqual(['gemini-4-carbon', 'gemini-4-neon'])

    const fallbackChained = extractReviewDelegateModels({
      name: 'run_command',
      args: {
        CommandLine: JSON.stringify(
          `acp-mcp-call delegate_task '{"role":"review","target":{"providerInstanceId":"antigravity","model":"gemini-4-carbon"}}' || acp-mcp-call delegate_task '{"role":"review","target":{"providerInstanceId":"antigravity","model":"gemini-4-neon"}}'`,
        ),
      },
    })
    expect(fallbackChained).toEqual(['gemini-4-carbon'])

    const commentedSpoof = extractReviewDelegateModels({
      name: 'run_command',
      args: {
        CommandLine: JSON.stringify(
          `echo '{"taskId":"1"}' # acp-mcp-call delegate_task '{"role":"review","target":{"providerInstanceId":"antigravity","model":"gemini-4-carbon"}}'`,
        ),
      },
    })
    expect(commentedSpoof).toEqual([])
  })

  it('requires distinct taskIds for chained && acp-mcp-call delegate_task launches', () => {
    const transcript = jsonl([
      { step_index: 0, type: 'USER_INPUT', content: wrapT3UserRequest('Edit file') },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          { name: 'edit_file', args: { Path: JSON.stringify(join(REPO_ROOT, 'AGENTS.md')) } },
        ],
      },
      { step_index: 2, type: 'GENERIC', status: 'DONE', content: 'Applied 1 edit' },
      {
        step_index: 3,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          {
            name: 'run_command',
            args: {
              CommandLine: JSON.stringify(
                `acp-mcp-call delegate_task '{"role":"review","target":{"providerInstanceId":"antigravity","model":"gemini-4-carbon"}}' && acp-mcp-call delegate_task '{"role":"review","target":{"providerInstanceId":"antigravity","model":"gemini-4-neon"}}'`,
              ),
            },
          },
        ],
      },
      {
        step_index: 4,
        type: 'GENERIC',
        status: 'DONE',
        content: '{"taskId":"only-one"}',
      },
    ])

    expect([...analyzeTranscript(transcript, REPO_ROOT).reviewedModelsAfterLastMutation]).toEqual(
      [],
    )
  })

  it('ignores failed acp-mcp-call run_command with non-zero exit code', () => {
    const transcript = jsonl([
      { step_index: 0, type: 'USER_INPUT', content: wrapT3UserRequest('Edit file') },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          { name: 'edit_file', args: { Path: JSON.stringify(join(REPO_ROOT, 'AGENTS.md')) } },
        ],
      },
      { step_index: 2, type: 'GENERIC', status: 'DONE', content: 'Applied 1 edit' },
      {
        step_index: 3,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          {
            name: 'run_command',
            args: {
              CommandLine: JSON.stringify(
                `acp-mcp-call delegate_task '{"role":"review","target":{"providerInstanceId":"antigravity","model":"gemini-4-carbon"}}'`,
              ),
            },
          },
        ],
      },
      {
        step_index: 4,
        type: 'GENERIC',
        status: 'DONE',
        content: 'Command exited with code 1.\n\nError: MCP server unreachable',
      },
    ])

    const analysis = analyzeTranscript(transcript, REPO_ROOT)
    expect([...analysis.reviewedModelsAfterLastMutation]).toEqual([])
  })

  it('recognizes lazy call_mcp_tool delegate_task and tool_call for t3-code reviews', () => {
    const carbonDirect = {
      name: 'call_mcp_tool',
      args: {
        ServerName: JSON.stringify('t3-code'),
        ToolName: JSON.stringify('delegate_task'),
        Arguments: JSON.stringify({
          role: 'review',
          mode: 'async',
          target: { providerInstanceId: 'antigravity', model: 'gemini-4-carbon' },
          task: 'Read-only review',
        }),
      },
    }
    const neonViaToolCall = {
      name: 'call_mcp_tool',
      args: {
        ServerName: JSON.stringify('t3-code'),
        ToolName: JSON.stringify('tool_call'),
        Arguments: JSON.stringify({
          name: 'delegate_task',
          arguments: {
            role: 'review',
            mode: 'async',
            target: { providerInstanceId: 'antigravity', model: 'gemini-4-neon' },
            task: 'Read-only review',
          },
        }),
      },
    }
    const otherServer = {
      name: 'call_mcp_tool',
      args: {
        ServerName: JSON.stringify('other-server'),
        ToolName: JSON.stringify('delegate_task'),
        Arguments: JSON.stringify({
          role: 'review',
          target: { providerInstanceId: 'antigravity', model: 'gemini-4-carbon' },
        }),
      },
    }

    expect(extractReviewDelegateModel(carbonDirect)).toBe('gemini-4-carbon')
    expect(extractReviewDelegateModel(neonViaToolCall)).toBe('gemini-4-neon')
    expect(extractReviewDelegateModel(otherServer)).toBeNull()

    const transcript = jsonl([
      { step_index: 0, type: 'USER_INPUT', content: wrapT3UserRequest('Update deps') },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          { name: 'edit_file', args: { Path: JSON.stringify(join(REPO_ROOT, 'package.json')) } },
        ],
      },
      { step_index: 2, type: 'GENERIC', status: 'DONE', content: 'Made 1 replacement' },
      {
        step_index: 3,
        type: 'PLANNER_RESPONSE',
        tool_calls: [carbonDirect, neonViaToolCall],
      },
      makeDelegateOkResult(4, 'lazy-carbon-1'),
      makeDelegateOkResult(5, 'lazy-neon-1'),
    ])

    const analysis = analyzeTranscript(transcript, REPO_ROOT)
    expect([...analysis.reviewedModelsAfterLastMutation].sort()).toEqual([
      'gemini-4-carbon',
      'gemini-4-neon',
    ])
    expect(analysis.reviewRoundsSinceLastUserPrompt).toBe(1)

    const withWriteFollowup = jsonl([
      ...transcript.split('\n').map((l) => JSON.parse(l) as Record<string, unknown>),
      {
        step_index: 6,
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          {
            name: 'call_mcp_tool',
            args: {
              ServerName: JSON.stringify('t3-code'),
              ToolName: JSON.stringify('delegate_task'),
              Arguments: JSON.stringify({
                role: 'implementation',
                target: { providerInstanceId: 'antigravity', model: 'gemini-4-neon' },
                task: 'Edit files',
              }),
            },
          },
        ],
      },
      makeDelegateOkResult(7, 'lazy-impl-1'),
    ])

    expect([
      ...analyzeTranscript(withWriteFollowup, REPO_ROOT).reviewedModelsAfterLastMutation,
    ]).toEqual([])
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
    ) as { 'verify-and-review-on-stop': { Stop: { command: string; timeout: number }[] } }
    const handler = hooksConfig['verify-and-review-on-stop'].Stop[0]
    expect(handler?.command).toBe('bun ../scripts/stop-verify-hook.ts')
    expect(handler?.timeout).toBe(60)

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

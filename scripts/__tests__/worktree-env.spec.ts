import { describe, expect, it } from 'bun:test'
import {
  buildWorktreeDbName,
  findOrphanTestDbs,
  parseWorktreeListPorcelain,
  resolveTestDatasourceUrl,
  withDatabaseName,
  worktreeHash,
} from '../worktree-env'

describe('scripts/worktree-env', () => {
  it('generates deterministic 8-char hex hashes and _test database names', () => {
    const hash = worktreeHash('/tmp/example-worktree')
    expect(hash).toMatch(/^[0-9a-f]{8}$/)
    expect(buildWorktreeDbName('/tmp/example-worktree', true)).toBe(`lists_${hash}_test`)
    expect(buildWorktreeDbName('/tmp/example-worktree', false)).toBe('lists_test')
  })

  it('replaces database name cleanly in DSN', () => {
    expect(
      withDatabaseName('postgresql://le_xot:abc@127.0.0.1:5432/lists_test', 'lists_deadbeef_test'),
    ).toBe('postgresql://le_xot:abc@127.0.0.1:5432/lists_deadbeef_test')
  })

  it('respects explicit TEST_DATASOURCE_URL over worktree isolation', () => {
    const explicit = 'postgresql://ci:pw@127.0.0.1:5432/lists_test'
    expect(
      resolveTestDatasourceUrl({
        cwd: '/tmp/wt-a',
        env: { TEST_DATASOURCE_URL: explicit },
        linkedWorktree: true,
      }),
    ).toEqual({
      url: explicit,
      dbName: 'lists_test',
      isolated: false,
    })
  })

  it('isolates linked worktrees and keeps default lists_test on main checkout', () => {
    const wt = resolveTestDatasourceUrl({
      cwd: '/tmp/wt-feature-1',
      env: {},
      linkedWorktree: true,
    })
    expect(wt.isolated).toBe(true)
    expect(wt.dbName).toMatch(/^lists_[0-9a-f]{8}_test$/)
    expect(wt.url).toEndWith(`/${wt.dbName}`)

    const main = resolveTestDatasourceUrl({
      cwd: '/tmp/main-repo',
      env: {},
      linkedWorktree: false,
    })
    expect(main.isolated).toBe(false)
    expect(main.dbName).toBe('lists_test')
  })

  it('parses git worktree list --porcelain and finds only orphan worktree test DBs', () => {
    const active = parseWorktreeListPorcelain(`
worktree /repo/main
HEAD abc123
branch refs/heads/master

worktree /repo/wt-active
HEAD def456
branch refs/heads/feat/x
`)
    expect(active).toEqual(['/repo/main', '/repo/wt-active'])

    const activeDb = buildWorktreeDbName('/repo/wt-active', true)
    const orphanDb = buildWorktreeDbName('/repo/wt-deleted', true)

    expect(
      findOrphanTestDbs(
        ['postgres', 'lists', 'lists_test', activeDb, orphanDb, 'other_app_test'],
        active,
      ),
    ).toEqual([orphanDb])
  })
})

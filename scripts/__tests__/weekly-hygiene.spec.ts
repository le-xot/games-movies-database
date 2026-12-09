import { describe, expect, it } from 'bun:test'
import { buildHygieneReport, parseOutdatedTable } from '../weekly-hygiene'

describe('scripts/weekly-hygiene', () => {
  it('parses bun outdated table rows and ignores headers and separators', () => {
    const sample = `
|------------------------------------------------|---------|--------|--------|-----------|
| Package                                        | Current | Update | Latest | Workspace |
|------------------------------------------------|---------|--------|--------|-----------|
| oxlint (dev)                                   | 1.96.0  | 1.97.0 | 1.97.0 | root      |
| vite (dev)                                     | 8.4.0   | 8.4.1  | 8.5.0  | frontend  |
|------------------------------------------------|---------|--------|--------|-----------|
`
    expect(parseOutdatedTable(sample)).toEqual([
      { pkg: 'oxlint (dev)', current: '1.96.0', latest: '1.97.0' },
      { pkg: 'vite (dev)', current: '8.4.0', latest: '8.5.0' },
    ])
  })

  it('marks report clean when verify passes, AGENTS.md fits budget, and no packages are outdated', () => {
    const res = buildHygieneReport({
      verifyOk: true,
      failedChecks: [],
      agentsLines: 75,
      agentsMaxLines: 120,
      outdated: [],
    })
    expect(res.clean).toBe(true)
    expect(res.markdown).toContain('PASS')
    expect(res.markdown).toContain('75 / 120 lines')
  })

  it('marks report dirty and lists failed checks and outdated dependencies', () => {
    const res = buildHygieneReport({
      verifyOk: false,
      failedChecks: ['lint', 'test:frontend'],
      agentsLines: 135,
      agentsMaxLines: 120,
      outdated: [{ pkg: 'elysia', current: '1.4.32', latest: '1.5.0' }],
      runUrl: 'https://github.com/le-xot/games-movies-database/actions/runs/1',
    })
    expect(res.clean).toBe(false)
    expect(res.markdown).toContain('FAIL (lint, test:frontend)')
    expect(res.markdown).toContain('(over budget)')
    expect(res.markdown).toContain('| `elysia` | `1.4.32` | `1.5.0` |')
  })
})

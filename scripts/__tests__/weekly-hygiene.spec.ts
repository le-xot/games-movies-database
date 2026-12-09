import { describe, expect, it } from 'bun:test'
import { buildHygieneReport, parseOutdatedTable } from '../weekly-hygiene'

describe('scripts/weekly-hygiene', () => {
  it('parses bun outdated -r table rows including workspace column', () => {
    const sample = `
|------------------------------------------------|---------|--------|--------|-----------|
| Package                                        | Current | Update | Latest | Workspace |
|------------------------------------------------|---------|--------|--------|-----------|
| oxlint (dev)                                   | 1.96.0  | 1.97.0 | 1.97.0 | root      |
| vite (dev)                                     | 8.4.0   | 8.4.1  | 8.5.0  | frontend  |
|------------------------------------------------|---------|--------|--------|-----------|
`
    expect(parseOutdatedTable(sample)).toEqual([
      { pkg: 'oxlint (dev)', current: '1.96.0', latest: '1.97.0', workspace: 'root' },
      { pkg: 'vite (dev)', current: '8.4.0', latest: '8.5.0', workspace: 'frontend' },
    ])
  })

  it('marks report clean when verify passes and AGENTS.md fits budget even with informational outdated packages', () => {
    const res = buildHygieneReport({
      verifyOk: true,
      failedChecks: [],
      agentsLines: 75,
      agentsMaxLines: 120,
      outdated: [{ pkg: 'oxlint (dev)', current: '1.96.0', latest: '1.97.0', workspace: 'root' }],
    })
    expect(res.clean).toBe(true)
    expect(res.markdown).toContain('PASS')
    expect(res.markdown).toContain('1 (informational)')
    expect(res.markdown).toContain('| `oxlint (dev)` | `root` | `1.96.0` | `1.97.0` |')
  })

  it('marks report dirty when verify fails, AGENTS.md exceeds budget, or bun outdated fails', () => {
    const res = buildHygieneReport({
      verifyOk: false,
      failedChecks: ['lint', 'test:frontend'],
      agentsLines: 135,
      agentsMaxLines: 120,
      outdated: [],
      outdatedError: 'network timeout',
      runUrl: 'https://github.com/le-xot/games-movies-database/actions/runs/1',
    })
    expect(res.clean).toBe(false)
    expect(res.markdown).toContain('FAIL (lint, test:frontend)')
    expect(res.markdown).toContain('(over budget)')
    expect(res.markdown).toContain('ERROR (network timeout)')
  })
})

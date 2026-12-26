import { describe, expect, it } from 'bun:test'
import {
  filterStudioArtifacts,
  formatArtifactSize,
  isSafeArtifactUrl,
} from '@/pages/studio/composables/studio-artifacts-helpers'
import {
  formatStudioFullDate,
  formatStudioShortDate,
} from '@/pages/studio/composables/studio-date-format'
import type { ArtifactItemDto } from '@/lib/api'

function makeArtifact(overrides: Partial<ArtifactItemDto> = {}): ArtifactItemDto {
  return {
    id: 'report-abcd1234',
    url: 'https://artifacts.le-xot.dev/a/report-abcd1234',
    title: 'Отчёт по тестам',
    contentType: 'text/html; charset=utf-8',
    sizeBytes: 2048,
    etag: '"1234"',
    createdAt: '2026-12-09T10:00:00.000Z',
    updatedAt: '2026-12-09T12:00:00.000Z',
    expiresAt: null,
    ...overrides,
  }
}

describe('studio artifacts helpers', () => {
  it('allows only pinned artifact hosts with /a/ path', () => {
    expect(isSafeArtifactUrl('https://artifacts.le-xot.dev/a/demo-1234')).toBe(true)
    expect(isSafeArtifactUrl('http://localhost:8787/a/demo-1234')).toBe(true)
    expect(isSafeArtifactUrl('http://127.0.0.1:8787/a/demo-1234')).toBe(true)
    expect(isSafeArtifactUrl('https://evil.example/a/demo-1234')).toBe(false)
    expect(isSafeArtifactUrl('http://artifacts.le-xot.dev/a/demo-1234')).toBe(false)
    expect(isSafeArtifactUrl('https://artifacts.le-xot.dev/api/artifacts')).toBe(false)
    expect(isSafeArtifactUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeArtifactUrl('data:text/html,<h1>hi</h1>')).toBe(false)
    expect(isSafeArtifactUrl('not a url')).toBe(false)
  })

  it('formats artifact byte sizes in Russian units', () => {
    expect(formatArtifactSize(null)).toBe('—')
    expect(formatArtifactSize(-1)).toBe('—')
    expect(formatArtifactSize(512)).toBe('512 Б')
    expect(formatArtifactSize(7488)).toBe('7.3 КБ')
    expect(formatArtifactSize(2 * 1024 * 1024)).toBe('2.00 МБ')
  })

  it('formats valid and invalid short/full dates without trailing year suffix', () => {
    expect(formatStudioShortDate(null)).toBe('—')
    expect(formatStudioShortDate('not-a-date')).toBe('—')
    const shortDate = formatStudioShortDate('2026-12-09T12:00:00.000Z')
    expect(shortDate).toMatch(/9.+2026/)
    expect(shortDate).not.toMatch(/г\.$/)

    expect(formatStudioFullDate(null)).toBe('')
    expect(formatStudioFullDate('not-a-date')).toBe('')
    expect(formatStudioFullDate('2026-12-09T12:00:00.000Z')).toMatch(/2026/)
  })

  it('filters by title, id, or exact URL without matching domain/scheme substrings', () => {
    const older = makeArtifact({
      id: 'alpha-1111',
      url: 'https://artifacts.le-xot.dev/a/alpha-1111',
      title: 'Старый отчёт',
      updatedAt: '2026-12-08T10:00:00.000Z',
    })
    const newer = makeArtifact({
      id: 'beta-2222',
      url: 'https://artifacts.le-xot.dev/a/beta-2222',
      title: 'Новый дашборд',
      updatedAt: '2026-12-10T10:00:00.000Z',
    })
    const untitled = makeArtifact({
      id: 'gamma-3333',
      url: 'https://artifacts.le-xot.dev/a/gamma-3333',
      title: null,
      updatedAt: null,
      createdAt: null,
    })

    expect(filterStudioArtifacts([older, untitled, newer], '').map((a) => a.id)).toEqual([
      'beta-2222',
      'alpha-1111',
      'gamma-3333',
    ])

    expect(filterStudioArtifacts([older, untitled, newer], 'дашборд').map((a) => a.id)).toEqual([
      'beta-2222',
    ])

    expect(filterStudioArtifacts([older, untitled, newer], 'GAMMA').map((a) => a.id)).toEqual([
      'gamma-3333',
    ])

    expect(
      filterStudioArtifacts(
        [older, untitled, newer],
        'https://artifacts.le-xot.dev/a/alpha-1111',
      ).map((a) => a.id),
    ).toEqual(['alpha-1111'])

    // Домен и протокол не должны матчить все строки подряд.
    expect(filterStudioArtifacts([older, untitled, newer], 'https')).toEqual([])
    expect(filterStudioArtifacts([older, untitled, newer], 'le-xot')).toEqual([])
  })
})

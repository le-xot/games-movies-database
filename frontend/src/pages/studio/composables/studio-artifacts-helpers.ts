import {
  formatStudioFullDate,
  formatStudioShortDate,
} from '@/pages/studio/composables/studio-date-format'
import type { ArtifactItemDto } from '@/lib/api'

const ALLOWED_HTTPS_HOSTS = new Set(['artifacts.le-xot.dev'])
const ALLOWED_DEV_HOSTS = new Set(['localhost', '127.0.0.1'])

export function isSafeArtifactUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    if (!parsed.pathname.startsWith('/a/')) return false
    if (parsed.protocol === 'https:') {
      return ALLOWED_HTTPS_HOSTS.has(parsed.hostname)
    }
    if (parsed.protocol === 'http:') {
      return ALLOWED_DEV_HOSTS.has(parsed.hostname)
    }
    return false
  } catch {
    return false
  }
}

export function formatArtifactSize(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${Math.round(bytes)} Б`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`
}

export function formatArtifactShortDate(iso: string | null): string {
  return formatStudioShortDate(iso)
}

export function formatArtifactFullDate(iso: string | null): string {
  return formatStudioFullDate(iso)
}

export function filterStudioArtifacts(
  artifacts: readonly ArtifactItemDto[],
  query: string,
): ArtifactItemDto[] {
  const needle = query.trim().toLowerCase()

  const filtered = needle
    ? artifacts.filter((artifact) => {
        if (artifact.id.toLowerCase().includes(needle)) return true
        if (artifact.title?.toLowerCase().includes(needle)) return true
        return artifact.url.toLowerCase() === needle
      })
    : [...artifacts]

  return filtered.sort((a, b) => {
    const aTime = Date.parse(a.updatedAt ?? a.createdAt ?? '')
    const bTime = Date.parse(b.updatedAt ?? b.createdAt ?? '')
    const aValid = Number.isFinite(aTime)
    const bValid = Number.isFinite(bTime)

    if (aValid && bValid && aTime !== bTime) return bTime - aTime
    if (aValid !== bValid) return bValid ? 1 : -1

    return a.id.localeCompare(b.id)
  })
}

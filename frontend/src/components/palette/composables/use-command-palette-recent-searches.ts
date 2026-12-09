import { ref } from 'vue'
import { STORAGE_KEYS } from '@/lib/storage-keys'

export const PALETTE_RECENT_SEARCHES_LIMIT = 5

export function parseRecentSearches(
  raw: string | null | undefined,
  limit = PALETTE_RECENT_SEARCHES_LIMIT,
): string[] {
  if (!raw || limit <= 0) return []

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }

  if (!Array.isArray(parsed)) return []

  const seen = new Set<string>()
  const result: string[] = []

  for (const item of parsed) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (!trimmed) continue

    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue

    seen.add(key)
    result.push(trimmed)
    if (result.length >= limit) break
  }

  return result
}

export function addRecentSearch(
  searches: readonly string[],
  query: string,
  limit = PALETTE_RECENT_SEARCHES_LIMIT,
): string[] {
  if (limit <= 0) return []

  const trimmed = query.trim()
  if (!trimmed) return [...searches]

  const key = trimmed.toLowerCase()
  const rest = searches.filter((item) => item.trim().toLowerCase() !== key)
  return [trimmed, ...rest].slice(0, limit)
}

export function removeRecentSearch(searches: readonly string[], target: string): string[] {
  return searches.filter((item) => item !== target)
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false
  return left.every((item, index) => item === right[index])
}

function readRecentSearches(): string[] {
  try {
    return parseRecentSearches(globalThis.localStorage?.getItem(STORAGE_KEYS.paletteRecentSearches))
  } catch {
    return []
  }
}

function writeRecentSearches(searches: readonly string[]) {
  try {
    if (searches.length === 0) {
      globalThis.localStorage?.removeItem(STORAGE_KEYS.paletteRecentSearches)
      return
    }
    globalThis.localStorage?.setItem(STORAGE_KEYS.paletteRecentSearches, JSON.stringify(searches))
  } catch {
    // Приватный режим или переполненное хранилище — история останется жить в памяти.
  }
}

export function useCommandPaletteRecentSearches() {
  const recentSearches = ref<string[]>(readRecentSearches())

  function update(next: string[]) {
    if (sameList(recentSearches.value, next)) return
    recentSearches.value = next
    writeRecentSearches(next)
  }

  function add(query: string) {
    update(addRecentSearch(recentSearches.value, query))
  }

  function remove(target: string) {
    update(removeRecentSearch(recentSearches.value, target))
  }

  function clear() {
    update([])
  }

  return { recentSearches, add, remove, clear }
}

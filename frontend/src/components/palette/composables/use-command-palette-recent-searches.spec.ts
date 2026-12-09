import { afterEach, describe, expect, it } from 'bun:test'
import { STORAGE_KEYS } from '@/lib/storage-keys'
import {
  PALETTE_RECENT_SEARCHES_LIMIT,
  addRecentSearch,
  parseRecentSearches,
  removeRecentSearch,
  useCommandPaletteRecentSearches,
} from './use-command-palette-recent-searches'

function createMemoryStorage(initial: Record<string, string> = {}): Storage {
  const store = new Map(Object.entries(initial))

  return {
    get length() {
      return store.size
    },
    clear() {
      store.clear()
    },
    getItem(key: string) {
      return store.get(key) ?? null
    },
    key(index: number) {
      return [...store.keys()][index] ?? null
    },
    removeItem(key: string) {
      store.delete(key)
    },
    setItem(key: string, value: string) {
      store.set(key, value)
    },
  }
}

const originalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

function setGlobalStorage(storage: Storage | undefined) {
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  })
}

afterEach(() => {
  if (originalStorageDescriptor) {
    Object.defineProperty(globalThis, 'localStorage', originalStorageDescriptor)
  } else {
    Reflect.deleteProperty(globalThis, 'localStorage')
  }
})

describe('parseRecentSearches', () => {
  it('returns an empty list for missing or invalid payloads', () => {
    expect(parseRecentSearches(null)).toEqual([])
    expect(parseRecentSearches(undefined)).toEqual([])
    expect(parseRecentSearches('')).toEqual([])
    expect(parseRecentSearches('{broken')).toEqual([])
    expect(parseRecentSearches('{"a":1}')).toEqual([])
  })

  it('trims values, drops invalid entries, deduplicates case-insensitively, and caps at 5', () => {
    const raw = JSON.stringify([
      '  Elden Ring  ',
      '',
      '   ',
      42,
      null,
      'elden ring',
      'Hades',
      'Берсерк',
      'Dune',
      'Balatro',
      'Overflow',
    ])

    expect(parseRecentSearches(raw)).toEqual(['Elden Ring', 'Hades', 'Берсерк', 'Dune', 'Balatro'])
  })
})

describe('addRecentSearch', () => {
  it('ignores blank queries', () => {
    expect(addRecentSearch(['Hades'], '')).toEqual(['Hades'])
    expect(addRecentSearch(['Hades'], '   ')).toEqual(['Hades'])
  })

  it('prepends a new query and trims to the limit of 5', () => {
    let list: string[] = []
    for (const query of ['one', 'two', 'three', 'four', 'five', 'six']) {
      list = addRecentSearch(list, query)
    }

    expect(list).toHaveLength(PALETTE_RECENT_SEARCHES_LIMIT)
    expect(list).toEqual(['six', 'five', 'four', 'three', 'two'])
  })

  it('moves an existing query to the front case-insensitively with latest casing', () => {
    expect(addRecentSearch(['Hades', 'Elden Ring', 'Dune'], '  elden ring ')).toEqual([
      'elden ring',
      'Hades',
      'Dune',
    ])
  })

  it('respects custom limits', () => {
    expect(addRecentSearch(['a', 'b'], 'c', 2)).toEqual(['c', 'a'])
    expect(addRecentSearch(['a', 'b'], 'c', 0)).toEqual([])
  })
})

describe('removeRecentSearch', () => {
  it('removes only the matching entry', () => {
    expect(removeRecentSearch(['Hades', 'Dune', 'Balatro'], 'Dune')).toEqual(['Hades', 'Balatro'])
  })
})

describe('useCommandPaletteRecentSearches', () => {
  it('hydrates from localStorage and persists add, remove, and clear', () => {
    const storage = createMemoryStorage({
      [STORAGE_KEYS.paletteRecentSearches]: JSON.stringify(['Hades', 'Dune']),
    })
    setGlobalStorage(storage)

    const { recentSearches, add, remove, clear } = useCommandPaletteRecentSearches()
    expect(recentSearches.value).toEqual(['Hades', 'Dune'])

    add('Берсерк')
    expect(recentSearches.value).toEqual(['Берсерк', 'Hades', 'Dune'])
    expect(storage.getItem(STORAGE_KEYS.paletteRecentSearches)).toBe(
      JSON.stringify(['Берсерк', 'Hades', 'Dune']),
    )

    remove('Hades')
    expect(recentSearches.value).toEqual(['Берсерк', 'Dune'])
    expect(storage.getItem(STORAGE_KEYS.paletteRecentSearches)).toBe(
      JSON.stringify(['Берсерк', 'Dune']),
    )

    clear()
    expect(recentSearches.value).toEqual([])
    expect(storage.getItem(STORAGE_KEYS.paletteRecentSearches)).toBeNull()
  })

  it('removes the storage key when the last remaining entry is removed', () => {
    const storage = createMemoryStorage({
      [STORAGE_KEYS.paletteRecentSearches]: JSON.stringify(['Hades']),
    })
    setGlobalStorage(storage)

    const { recentSearches, remove } = useCommandPaletteRecentSearches()
    remove('Hades')

    expect(recentSearches.value).toEqual([])
    expect(storage.getItem(STORAGE_KEYS.paletteRecentSearches)).toBeNull()
  })

  it('keeps working in memory when localStorage throws', () => {
    const throwingStorage: Storage = {
      length: 0,
      clear() {
        throw new Error('blocked')
      },
      getItem() {
        throw new Error('blocked')
      },
      key() {
        return null
      },
      removeItem() {
        throw new Error('blocked')
      },
      setItem() {
        throw new Error('blocked')
      },
    }
    setGlobalStorage(throwingStorage)

    const { recentSearches, add, clear } = useCommandPaletteRecentSearches()
    expect(recentSearches.value).toEqual([])

    add('Hades')
    expect(recentSearches.value).toEqual(['Hades'])

    clear()
    expect(recentSearches.value).toEqual([])
  })
})

import { describe, expect, it } from 'bun:test'
import { effectScope, nextTick, ref } from 'vue'
import {
  createLatestGuard,
  filterCommands,
  useCommandPaletteSearch,
} from './use-command-palette-search'

const commands = [
  { name: 'Советы', path: '/db/suggestion' },
  { name: 'Игры', path: '/db/games' },
  { name: 'Аниме', path: '/db/anime' },
  { name: 'Статистика', path: '/db/stats' },
]

describe('filterCommands', () => {
  it('returns all commands for an empty query', () => {
    expect(filterCommands(commands, '')).toEqual(commands)
  })

  it('returns all commands for a whitespace-only query', () => {
    expect(filterCommands(commands, '   ')).toEqual(commands)
  })

  it('matches case-insensitively on a substring', () => {
    expect(filterCommands(commands, 'СТАТ')).toEqual([commands[3]])
  })

  it('trims the query before matching', () => {
    expect(filterCommands(commands, '  ани ')).toEqual([commands[2]])
  })

  it('returns nothing when no command matches', () => {
    expect(filterCommands(commands, 'слово')).toEqual([])
  })
})

describe('createLatestGuard', () => {
  it('supersedes older requests and keeps only the newest as latest', () => {
    const guard = createLatestGuard()
    const first = guard.next()
    const second = guard.next()

    expect(guard.isLatest(first)).toBe(false)
    expect(guard.isLatest(second)).toBe(true)
  })
})

describe('useCommandPaletteSearch', () => {
  it('debounces typed queries and cancels pending search when closed early', async () => {
    const requested: string[] = []
    const isOpen = ref(true)
    const scope = effectScope()

    const state = scope.run(() =>
      useCommandPaletteSearch({
        isOpen,
        commands: ref([]),
        debounceMs: 20,
        fetchRecords: async (search) => {
          requested.push(search)
          return []
        },
      }),
    )!

    expect(requested).toEqual([''])

    state.query.value = '  Elden  '
    await nextTick()
    expect(state.hasExecutedSearch('Elden')).toBe(false)

    await Bun.sleep(35)
    expect(requested).toEqual(['', 'Elden'])
    expect(state.hasExecutedSearch('Elden')).toBe(true)

    state.query.value = 'aborted'
    await nextTick()
    isOpen.value = false
    await nextTick()
    await Bun.sleep(35)

    expect(requested).toEqual(['', 'Elden'])
    expect(state.hasExecutedSearch('aborted')).toBe(false)
    scope.stop()
  })

  it('runs applySearch immediately without duplicating on debounce and reloads when cleared', async () => {
    const requested: string[] = []
    const isOpen = ref(true)
    const scope = effectScope()

    const state = scope.run(() =>
      useCommandPaletteSearch({
        isOpen,
        commands: ref([]),
        debounceMs: 20,
        fetchRecords: async (search) => {
          requested.push(search)
          return []
        },
      }),
    )!

    state.applySearch('  Hades  ')
    expect(state.query.value).toBe('Hades')
    expect(requested).toEqual(['', 'Hades'])
    expect(state.hasExecutedSearch('Hades')).toBe(true)

    await Bun.sleep(35)
    expect(requested).toEqual(['', 'Hades'])

    state.query.value = ''
    await nextTick()
    await Bun.sleep(35)
    expect(requested).toEqual(['', 'Hades', ''])
    scope.stop()
  })

  it('does not mark failed searches as executed and allows retrying them', async () => {
    let attempts = 0
    const isOpen = ref(true)
    const scope = effectScope()

    const state = scope.run(() =>
      useCommandPaletteSearch({
        isOpen,
        commands: ref([]),
        debounceMs: 15,
        fetchRecords: async (search) => {
          if (search === 'retry') {
            attempts += 1
            if (attempts === 1) throw new Error('network')
          }
          return []
        },
      }),
    )!

    state.applySearch('retry')
    await Bun.sleep(10)

    expect(attempts).toBe(1)
    expect(state.hasExecutedSearch('retry')).toBe(false)
    expect(state.error.value).toBe('network')

    state.applySearch('retry')
    await Bun.sleep(10)

    expect(attempts).toBe(2)
    expect(state.hasExecutedSearch('retry')).toBe(true)
    expect(state.error.value).toBeNull()
    scope.stop()
  })

  it('loads matching 3D prints alongside records on active search queries', async () => {
    const isOpen = ref(true)
    const scope = effectScope()

    const state = scope.run(() =>
      useCommandPaletteSearch({
        isOpen,
        commands: ref([]),
        debounceMs: 15,
        fetchRecords: async () => [],
        fetchPrints: async (search) =>
          search
            ? [
                {
                  id: 'print-1',
                  folderId: null,
                  title: 'Моталка для пряжи (150%)',
                  description: null,
                  sourceUrl: null,
                  covers: [],
                  files: [],
                  createdAt: '2026-12-28T00:00:00.000Z',
                  updatedAt: '2026-12-28T00:00:00.000Z',
                },
              ]
            : [],
      }),
    )!

    await Bun.sleep(10)
    expect(state.prints.value).toEqual([])

    state.applySearch('Моталка')
    await Bun.sleep(10)
    expect(state.prints.value.map((p) => p.id)).toEqual(['print-1'])
    scope.stop()
  })
})

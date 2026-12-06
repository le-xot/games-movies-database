import { describe, expect, it, mock } from 'bun:test'
import { WordleDictionary, normalizeWord } from '@backend/modules/wordle/wordle.dictionary'
import type {
  WordleDailyWordEntry,
  WordleDictionaryRepository,
  WordleWordEntry,
} from '@backend/modules/wordle/repositories/drizzle-wordle-dictionary.repository'

function createInMemoryRepository(
  words: WordleWordEntry[],
  initialDaily: WordleDailyWordEntry[] = [],
) {
  const daily = new Map<string, string>(initialDaily.map((entry) => [entry.date, entry.word]))

  const repository: WordleDictionaryRepository = {
    findEnabledWords: mock(async () => words),
    findDailyWord: mock(async (date: string) => daily.get(date) ?? null),
    findAllDailyWords: mock(async () =>
      [...daily.entries()].map(([date, word]) => ({ date, word })),
    ),
    claimDailyWord: mock(async (date: string, word: string) => {
      const existing = daily.get(date)
      if (existing) return existing
      daily.set(date, word)
      return word
    }),
  }

  return { repository, daily }
}

const SAMPLE_WORDS: WordleWordEntry[] = [
  { word: 'слово', isAnswer: true },
  { word: 'кокос', isAnswer: true },
  { word: 'ежики', isAnswer: true },
  { word: 'птица', isAnswer: false },
]

describe('normalizeWord', () => {
  it('lowercases and trims the word', () => {
    expect(normalizeWord(' СЛОВО ')).toBe('слово')
  })

  it('replaces yo with ye', () => {
    expect(normalizeWord('ЁЖИКИ')).toBe('ежики')
  })
})

describe('WordleDictionary', () => {
  it('loads words from repository and caches lookups in memory', async () => {
    const { repository } = createInMemoryRepository(SAMPLE_WORDS)
    const dictionary = new WordleDictionary(repository)

    expect(await dictionary.isValidWord('слово')).toBe(true)
    expect(await dictionary.isValidWord('птица')).toBe(true)
    expect(await dictionary.isValidWord('словп')).toBe(false)
    expect(repository.findEnabledWords).toHaveBeenCalledTimes(1)
  })

  it('claims a daily answer once and serves subsequent lookups from cache', async () => {
    const { repository } = createInMemoryRepository(SAMPLE_WORDS)
    const dictionary = new WordleDictionary(repository)

    const first = await dictionary.getAnswerForDate('2026-09-20')
    const second = await dictionary.getAnswerForDate('2026-09-20')

    expect(first).toBe(second)
    expect(['слово', 'кокос', 'ежики']).toContain(first)
    expect(repository.claimDailyWord).toHaveBeenCalledTimes(1)
    expect(repository.findDailyWord).toHaveBeenCalledTimes(1)
  })

  it('exhausts every answer before repeating a word in a new cycle', async () => {
    const { repository } = createInMemoryRepository(SAMPLE_WORDS)
    const dictionary = new WordleDictionary(repository)

    const cycle1 = [
      await dictionary.getAnswerForDate('2026-09-20'),
      await dictionary.getAnswerForDate('2026-09-21'),
      await dictionary.getAnswerForDate('2026-09-22'),
    ]
    expect(new Set(cycle1)).toEqual(new Set(['слово', 'кокос', 'ежики']))

    const nextCycleWord = await dictionary.getAnswerForDate('2026-09-23')
    expect(['слово', 'кокос', 'ежики']).toContain(nextCycleWord)
  })

  it('respects pre-existing daily words loaded from repository', async () => {
    const { repository } = createInMemoryRepository(SAMPLE_WORDS, [
      { date: '2026-09-20', word: 'кокос' },
      { date: '2026-09-25', word: 'ежики' },
    ])
    const dictionary = new WordleDictionary(repository)

    expect(await dictionary.getAnswerForDate('2026-09-20')).toBe('кокос')
    expect(repository.claimDailyWord).not.toHaveBeenCalled()

    const scheduled = await dictionary.getScheduledAnswersFrom('2026-09-20')
    expect(new Set(scheduled)).toEqual(new Set(['кокос', 'ежики']))
  })

  it('deduplicates concurrent daily word claims for the same date', async () => {
    const { repository } = createInMemoryRepository(SAMPLE_WORDS)
    const dictionary = new WordleDictionary(repository)

    const [a, b, c] = await Promise.all([
      dictionary.getAnswerForDate('2026-09-20'),
      dictionary.getAnswerForDate('2026-09-20'),
      dictionary.getAnswerForDate('2026-09-20'),
    ])

    expect(a).toBe(b)
    expect(b).toBe(c)
    expect(repository.claimDailyWord).toHaveBeenCalledTimes(1)
  })

  it('uses the winner returned by claimDailyWord on concurrent instance conflict', async () => {
    const { repository } = createInMemoryRepository(SAMPLE_WORDS)
    repository.claimDailyWord = mock(async () => 'ежики')
    const dictionary = new WordleDictionary(repository)

    expect(await dictionary.getAnswerForDate('2026-09-20')).toBe('ежики')
    expect(await dictionary.getAnswerForDate('2026-09-20')).toBe('ежики')
    expect(repository.claimDailyWord).toHaveBeenCalledTimes(1)
  })

  it('retries loading lazily if initial table was empty', async () => {
    let words: WordleWordEntry[] = []
    const repository: WordleDictionaryRepository = {
      findEnabledWords: mock(async () => words),
      findDailyWord: mock(async () => null),
      findAllDailyWords: mock(async () => []),
      claimDailyWord: mock(async (_date: string, word: string) => word),
    }
    const dictionary = new WordleDictionary(repository)

    await dictionary.onModuleInit()
    expect(await dictionary.isValidWord('слово')).toBe(false)

    words = SAMPLE_WORDS
    expect(await dictionary.isValidWord('слово')).toBe(true)
  })

  it('returns a random answer excluding provided words and falls back when all excluded', async () => {
    const { repository } = createInMemoryRepository(SAMPLE_WORDS)
    const dictionary = new WordleDictionary(repository)

    expect(await dictionary.getRandomAnswer(['кокос', 'ежики'])).toBe('слово')
    expect(['слово', 'кокос', 'ежики']).toContain(
      await dictionary.getRandomAnswer(['слово', 'кокос', 'ежики']),
    )
  })

  it('throws when answers pool is empty', async () => {
    const { repository } = createInMemoryRepository([])
    const dictionary = new WordleDictionary(repository)

    await expect(dictionary.getAnswerForDate('2026-09-20')).rejects.toThrow(
      'Wordle answers list is empty',
    )
    await expect(dictionary.getRandomAnswer()).rejects.toThrow('Wordle answers list is empty')
  })
})

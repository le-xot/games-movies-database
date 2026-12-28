import { describe, expect, it } from 'bun:test'
import { WordleGameStatus, WordleLetterState } from '@/lib/api'
import {
  KEYBOARD_CODE_MAP,
  WORDLE_LEADERBOARD_SORT_OPTIONS,
  computeDailySummary,
  firstEmptyIndex,
  formatAttemptOrdinal,
  formatLeaderboardStreakSummary,
  formatWordleDateLong,
  formatWordleDateShort,
  hintLetters,
  isAtPersonalStreakRecord,
  lastFilledIndex,
  moveLetterInCells,
  normalizeWordleWord,
  placeLetterInCells,
  sanitizeDisplayLogin,
  sortWordleLeaderboard,
  weekdayShortRu,
} from '@/pages/wordle/constants/wordle-constants'
import type { WordleLeaderboardEntryDTO } from '@/lib/api'

const { CORRECT, PRESENT, ABSENT } = WordleLetterState

describe('yo support', () => {
  it('normalizes yo to ye in words and single letters', () => {
    expect(normalizeWordleWord('Актёр')).toBe('актер')
    expect(normalizeWordleWord('Ё')).toBe('е')
    expect(normalizeWordleWord('ё')).toBe('е')
  })

  it('maps physical Backquote to yo', () => {
    expect(KEYBOARD_CODE_MAP.Backquote).toBe('ё')
  })
})

describe('placeLetterInCells', () => {
  it('puts the letter exactly into the target cell, keeping holes around it', () => {
    expect(placeLetterInCells(['к', null, null, null, null], 2, 'т')).toEqual([
      'к',
      null,
      'т',
      null,
      null,
    ])
  })

  it('replaces the letter already in the cell', () => {
    expect(placeLetterInCells(['к', 'т'], 1, 'а')).toEqual(['к', 'а'])
  })

  it('clears a cell when the letter is null', () => {
    expect(placeLetterInCells(['к', 'т'], 0, null)).toEqual([null, 'т'])
  })

  it('ignores indexes outside the row', () => {
    expect(placeLetterInCells(['к', null], 5, 'а')).toEqual(['к', null])
    expect(placeLetterInCells(['к', null], -1, 'а')).toEqual(['к', null])
  })
})

describe('moveLetterInCells', () => {
  it('moves a letter into an empty cell and leaves a hole behind', () => {
    expect(moveLetterInCells(['а', null, null], 0, 2)).toEqual([null, null, 'а'])
  })

  it('swaps letters when the target cell is occupied', () => {
    expect(moveLetterInCells(['а', 'б', 'в'], 0, 2)).toEqual(['в', 'б', 'а'])
  })

  it('keeps the row when the source is empty or the target is its own cell', () => {
    expect(moveLetterInCells(['а', null], 0, 0)).toEqual(['а', null])
    expect(moveLetterInCells([null, 'а'], 0, 1)).toEqual([null, 'а'])
  })

  it('ignores indexes outside the row', () => {
    expect(moveLetterInCells(['а', null], 0, 5)).toEqual(['а', null])
    expect(moveLetterInCells(['а', null], 5, 0)).toEqual(['а', null])
    expect(moveLetterInCells(['а', null], -1, 0)).toEqual(['а', null])
  })
})

describe('firstEmptyIndex', () => {
  it('finds the leftmost empty cell', () => {
    expect(firstEmptyIndex(['а', 'б', null, 'в', null])).toBe(2)
    expect(firstEmptyIndex([null, 'а'])).toBe(0)
  })

  it('returns -1 for a full row', () => {
    expect(firstEmptyIndex(['а', 'б'])).toBe(-1)
  })
})

describe('lastFilledIndex', () => {
  it('finds the rightmost filled cell', () => {
    expect(lastFilledIndex(['а', null, 'в', null])).toBe(2)
    expect(lastFilledIndex([null, 'а'])).toBe(1)
  })

  it('returns -1 for an empty row', () => {
    expect(lastFilledIndex([null, null])).toBe(-1)
  })
})

describe('hintLetters', () => {
  it('returns an empty row without guesses', () => {
    expect(hintLetters([], 5)).toEqual([null, null, null, null, null])
  })

  it('takes the letter from the position guessed green', () => {
    expect(
      hintLetters([{ word: 'зебра', states: [ABSENT, CORRECT, ABSENT, ABSENT, ABSENT] }], 5),
    ).toEqual([null, 'е', null, null, null])
  })

  it('keeps the greens gathered in earlier guesses', () => {
    expect(
      hintLetters(
        [
          { word: 'зебра', states: [ABSENT, CORRECT, ABSENT, ABSENT, ABSENT] },
          { word: 'кобра', states: [CORRECT, ABSENT, ABSENT, ABSENT, ABSENT] },
        ],
        5,
      ),
    ).toEqual(['к', 'е', null, null, null])
  })

  it('keeps a green position after a miss in the following guess', () => {
    expect(
      hintLetters(
        [
          { word: 'зебра', states: [ABSENT, CORRECT, ABSENT, ABSENT, ABSENT] },
          { word: 'ежики', states: [ABSENT, ABSENT, PRESENT, ABSENT, ABSENT] },
        ],
        5,
      ),
    ).toEqual([null, 'е', null, null, null])
  })

  it('ignores present and absent letters', () => {
    const guesses = [{ word: 'кокос', states: [ABSENT, PRESENT, PRESENT, ABSENT, ABSENT] }]
    expect(hintLetters(guesses, 5)).toEqual([null, null, null, null, null])
  })

  it('stops at the requested word length', () => {
    const guesses = [{ word: 'слово', states: [CORRECT, CORRECT, CORRECT, CORRECT, CORRECT] }]
    expect(hintLetters(guesses, 3)).toEqual(['с', 'л', 'о'])
  })
})

describe('daily summary and formatting', () => {
  it('computes daily win rate and average winning attempts', () => {
    const summary = computeDailySummary([
      {
        userId: '1',
        login: 'a',
        profileImageUrl: '',
        color: '#000',
        avatarFrameId: null,
        status: WordleGameStatus.WON,
        attempts: 2,
        guesses: [],
      },
      {
        userId: '2',
        login: 'b',
        profileImageUrl: '',
        color: '#000',
        avatarFrameId: null,
        status: WordleGameStatus.WON,
        attempts: 5,
        guesses: [],
      },
      {
        userId: '3',
        login: 'c',
        profileImageUrl: '',
        color: '#000',
        avatarFrameId: null,
        status: WordleGameStatus.LOST,
        attempts: 6,
        guesses: [],
      },
    ])

    expect(summary).toEqual({ total: 3, wins: 2, winRate: 67, avgAttempts: 3.5 })
  })

  it('formats attempt ordinals and Russian dates for both strings and revived Dates', () => {
    expect(formatAttemptOrdinal(2)).toBe('со 2-й попытки')
    expect(formatAttemptOrdinal(3)).toBe('с 3-й попытки')
    expect(formatWordleDateShort('2026-12-05')).toBe('5 дек')
    expect(formatWordleDateShort(new Date('2026-12-05T00:00:00.000Z'))).toBe('5 дек')
    expect(formatWordleDateLong('2026-12-05')).toBe('5 декабря')
    expect(formatWordleDateLong(new Date('2026-12-05T00:00:00.000Z'))).toBe('5 декабря')
    expect(weekdayShortRu('2026-12-05')).toBe('Сб')
    expect(weekdayShortRu(new Date('2026-12-07T00:00:00.000Z'))).toBe('Пн')
  })

  it('strips stacked combining marks from Zalgo nicknames while keeping regular diacritics', () => {
    expect(sanitizeDisplayLogin('Лешот')).toBe('Лешот')
    expect(sanitizeDisplayLogin('Йошкар')).toBe('Йошкар')
    expect(sanitizeDisplayLogin('B\u0301\u0302\u0303C\u0308\u0323')).toBe('B\u0301C\u0308')
  })
})

describe('leaderboard sorting and streak helpers', () => {
  const entry = (overrides: Partial<WordleLeaderboardEntryDTO>): WordleLeaderboardEntryDTO => ({
    userId: 'u-1',
    login: 'alice',
    profileImageUrl: '',
    color: '#000',
    avatarFrameId: null,
    played: 10,
    wins: 8,
    winRate: 80,
    avgAttempts: 3.5,
    currentStreak: 2,
    maxStreak: 5,
    ...overrides,
  })

  it('exposes wins, current streak, and record streak sort options', () => {
    expect(WORDLE_LEADERBOARD_SORT_OPTIONS.map((option) => option.value)).toEqual([
      'wins',
      'streak',
      'record',
    ])
  })

  it('preserves canonical server order in wins mode without mutating input', () => {
    const entries = [
      entry({ userId: 'zero', login: 'newbie', wins: 0, maxStreak: 0, avgAttempts: 0 }),
      entry({ userId: 'cyrillic', login: 'борис', wins: 10, maxStreak: 5, avgAttempts: 3.1 }),
      entry({ userId: 'latin', login: 'alice', wins: 10, maxStreak: 5, avgAttempts: 3.1 }),
    ]

    const sorted = sortWordleLeaderboard(entries, 'wins')

    expect(sorted).not.toBe(entries)
    expect(sorted.map((item) => item.userId)).toEqual(['zero', 'cyrillic', 'latin'])
  })

  it('sorts by currentStreak and exercises maxStreak, wins, avgAttempts and login tiebreakers', () => {
    const entries = [
      entry({
        userId: 'zero-z',
        login: 'zara',
        wins: 0,
        avgAttempts: 0,
        currentStreak: 0,
        maxStreak: 0,
      }),
      entry({
        userId: 'zero-a',
        login: 'alex',
        wins: 0,
        avgAttempts: 0,
        currentStreak: 0,
        maxStreak: 0,
      }),
      entry({
        userId: 'cold-high-rec',
        login: 'dave',
        wins: 20,
        avgAttempts: 3.5,
        currentStreak: 0,
        maxStreak: 14,
      }),
      entry({
        userId: 'tie-slow',
        login: 'carl',
        wins: 10,
        avgAttempts: 4.2,
        currentStreak: 5,
        maxStreak: 5,
      }),
      entry({
        userId: 'tie-fast-z',
        login: 'zoe',
        wins: 10,
        avgAttempts: 2.8,
        currentStreak: 5,
        maxStreak: 5,
      }),
      entry({
        userId: 'tie-fast-a',
        login: 'anna',
        wins: 10,
        avgAttempts: 2.8,
        currentStreak: 5,
        maxStreak: 5,
      }),
      entry({
        userId: 'tie-more-wins',
        login: 'bob',
        wins: 15,
        avgAttempts: 4.9,
        currentStreak: 5,
        maxStreak: 5,
      }),
      entry({
        userId: 'hot-high-rec',
        login: 'mike',
        wins: 8,
        avgAttempts: 4.0,
        currentStreak: 5,
        maxStreak: 12,
      }),
      entry({
        userId: 'leader',
        login: 'kate',
        wins: 7,
        avgAttempts: 3.1,
        currentStreak: 7,
        maxStreak: 7,
      }),
    ]
    const snapshot = entries.map((item) => item.userId)

    expect(sortWordleLeaderboard(entries, 'streak').map((item) => item.userId)).toEqual([
      'leader',
      'hot-high-rec',
      'tie-more-wins',
      'tie-fast-a',
      'tie-fast-z',
      'tie-slow',
      'cold-high-rec',
      'zero-a',
      'zero-z',
    ])
    expect(entries.map((item) => item.userId)).toEqual(snapshot)
  })

  it('sorts by maxStreak and exercises currentStreak, wins, avgAttempts and login tiebreakers', () => {
    const entries = [
      entry({
        userId: 'zero',
        login: 'newbie',
        wins: 0,
        avgAttempts: 0,
        currentStreak: 0,
        maxStreak: 0,
      }),
      entry({
        userId: 'rec10-inactive',
        login: 'anna',
        wins: 40,
        avgAttempts: 2.5,
        currentStreak: 0,
        maxStreak: 10,
      }),
      entry({
        userId: 'rec10-slow',
        login: 'carl',
        wins: 12,
        avgAttempts: 4.4,
        currentStreak: 3,
        maxStreak: 10,
      }),
      entry({
        userId: 'rec10-fast-z',
        login: 'zoe',
        wins: 12,
        avgAttempts: 2.9,
        currentStreak: 3,
        maxStreak: 10,
      }),
      entry({
        userId: 'rec10-fast-a',
        login: 'alice',
        wins: 12,
        avgAttempts: 2.9,
        currentStreak: 3,
        maxStreak: 10,
      }),
      entry({
        userId: 'rec10-more-wins',
        login: 'bob',
        wins: 20,
        avgAttempts: 4.8,
        currentStreak: 3,
        maxStreak: 10,
      }),
      entry({
        userId: 'rec15-cold',
        login: 'mike',
        wins: 15,
        avgAttempts: 3.5,
        currentStreak: 0,
        maxStreak: 15,
      }),
    ]

    expect(sortWordleLeaderboard(entries, 'record').map((item) => item.userId)).toEqual([
      'rec15-cold',
      'rec10-more-wins',
      'rec10-fast-a',
      'rec10-fast-z',
      'rec10-slow',
      'rec10-inactive',
      'zero',
    ])
  })

  it('detects when an active streak matches the personal record', () => {
    expect(isAtPersonalStreakRecord({ currentStreak: 5, maxStreak: 5 })).toBe(true)
    expect(isAtPersonalStreakRecord({ currentStreak: 3, maxStreak: 8 })).toBe(false)
    expect(isAtPersonalStreakRecord({ currentStreak: 0, maxStreak: 0 })).toBe(false)
    expect(isAtPersonalStreakRecord({ currentStreak: 0, maxStreak: 4 })).toBe(false)
  })

  it('formats accessible streak summaries with Russian day plurals', () => {
    expect(formatLeaderboardStreakSummary({ currentStreak: 1, maxStreak: 2 })).toBe(
      'Текущая серия: 1 день, рекорд серии: 2 дня',
    )
    expect(formatLeaderboardStreakSummary({ currentStreak: 0, maxStreak: 12 })).toBe(
      'Текущая серия: 0 дней, рекорд серии: 12 дней',
    )
    expect(formatLeaderboardStreakSummary({ currentStreak: 21, maxStreak: 24 })).toBe(
      'Текущая серия: 21 день, рекорд серии: 24 дня',
    )
  })
})

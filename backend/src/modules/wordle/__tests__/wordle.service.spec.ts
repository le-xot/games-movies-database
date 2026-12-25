import { beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { WordleGameStatus, WsEvents } from '@gmdb/contract'
import { createMock } from '@backend/__tests__/helpers/mock-factory'
import {
  DrizzleWordleRepository,
  type WordleGameRecord,
} from '@backend/modules/wordle/repositories/drizzle-wordle.repository'
import { WordleLeaderboardCache } from '@backend/modules/wordle/wordle-leaderboard.cache'
import { getMoscowDateKey } from '@backend/modules/wordle/wordle.date'
import { WordleLetterState } from '@backend/modules/wordle/wordle.scoring'
import { WordleService } from '@backend/modules/wordle/wordle.service'
import { DomainEvents } from '@backend/utils/domain-events'
import { BadRequestError, ConflictError } from '@backend/utils/errors'
import type { WordleDictionary } from '@backend/modules/wordle/wordle.dictionary'

const NOW = new Date('2026-09-20T10:00:00.000Z')
const TODAY = getMoscowDateKey(NOW)
const ANSWER = 'слово'

const makeGame = (overrides?: Partial<WordleGameRecord>): WordleGameRecord => ({
  id: 'game-1',
  userId: 'user-1',
  date: TODAY,
  answer: ANSWER,
  guesses: [],
  status: WordleGameStatus.IN_PROGRESS,
  createdAt: '2026-09-20T09:00:00.000Z',
  ...overrides,
})

describe('WordleService', () => {
  let service: WordleService
  let mockRepo: DrizzleWordleRepository
  let cache: WordleLeaderboardCache
  let events: DomainEvents
  let mockDictionary: {
    isValidWord: ReturnType<typeof mock>
    getAnswerForDate: ReturnType<typeof mock>
  }

  beforeEach(() => {
    mockRepo = createMock(DrizzleWordleRepository)
    cache = new WordleLeaderboardCache(60_000)
    events = new DomainEvents()
    mockDictionary = {
      isValidWord: mock(async (word: string) =>
        ['слово', 'кокос', 'ежики', 'птица'].includes(word),
      ),
      getAnswerForDate: mock(async () => ANSWER),
    }
    service = new WordleService(
      mockRepo,
      mockDictionary as unknown as WordleDictionary,
      cache,
      events,
    )
  })

  describe('getState', () => {
    it('returns an empty in-progress state without a game', async () => {
      mockRepo.findByUserAndDate = mock(() => Promise.resolve(null))

      const state = await service.getState('user-1', NOW)

      expect(mockRepo.closeStaleGames).not.toHaveBeenCalled()
      expect(state).toMatchObject({
        date: TODAY,
        status: WordleGameStatus.IN_PROGRESS,
        attempts: 0,
        maxAttempts: 6,
        wordLength: 5,
        guesses: [],
        answer: null,
      })
      expect(state.msUntilNextWord).toBe(39_600_000)
    })

    it('hides the answer while the game is in progress', async () => {
      mockRepo.findByUserAndDate = mock(() => Promise.resolve(makeGame({ guesses: ['кокос'] })))

      const state = await service.getState('user-1', NOW)

      expect(state.answer).toBeNull()
      expect(state.attempts).toBe(1)
      expect(state.guesses[0]?.word).toBe('кокос')
    })

    it('reveals the answer after the game is finished', async () => {
      mockRepo.findByUserAndDate = mock(() =>
        Promise.resolve(makeGame({ guesses: [ANSWER], status: WordleGameStatus.WON })),
      )

      const state = await service.getState('user-1', NOW)

      expect(state.answer).toBe(ANSWER)
      expect(state.status).toBe(WordleGameStatus.WON)
    })
  })

  describe('makeGuess', () => {
    beforeEach(() => {
      mockRepo.findByUserAndDate = mock(() => Promise.resolve(makeGame()))
      mockRepo.appendGuess = mock((_id: string, word: string) =>
        Promise.resolve(makeGame({ guesses: [word], status: WordleGameStatus.IN_PROGRESS })),
      )
    })

    it('rejects words that are not five cyrillic letters', async () => {
      await expect(service.makeGuess('user-1', 'кот', NOW)).rejects.toThrow(BadRequestError)
      await expect(service.makeGuess('user-1', 'hello', NOW)).rejects.toThrow(BadRequestError)
      await expect(service.makeGuess('user-1', 'сл4во', NOW)).rejects.toThrow(BadRequestError)
      expect(mockRepo.appendGuess).not.toHaveBeenCalled()
    })

    it('rejects words missing from the dictionary', async () => {
      await expect(service.makeGuess('user-1', 'книга', NOW)).rejects.toThrow(
        new BadRequestError('Слово не найдено в словаре'),
      )
    })

    it('normalizes yo to ye before validation', async () => {
      await service.makeGuess('user-1', 'ЁЖИКИ', NOW)

      expect(mockRepo.appendGuess).toHaveBeenCalledWith('game-1', 'ежики', 0)
    })

    it('allows repeating a guess and spends an attempt', async () => {
      mockRepo.findByUserAndDate = mock(() => Promise.resolve(makeGame({ guesses: ['кокос'] })))
      mockRepo.appendGuess = mock((_id: string, word: string) =>
        Promise.resolve(
          makeGame({ guesses: ['кокос', word], status: WordleGameStatus.IN_PROGRESS }),
        ),
      )

      const state = await service.makeGuess('user-1', 'кокос', NOW)

      expect(mockRepo.appendGuess).toHaveBeenCalledWith('game-1', 'кокос', 1)
      expect(state.attempts).toBe(2)
      expect(state.status).toBe(WordleGameStatus.IN_PROGRESS)
    })

    it('wins when the answer is guessed', async () => {
      mockRepo.appendGuess = mock(() =>
        Promise.resolve(makeGame({ guesses: [ANSWER], status: WordleGameStatus.WON })),
      )

      const state = await service.makeGuess('user-1', ANSWER, NOW)

      expect(mockRepo.appendGuess).toHaveBeenCalledWith('game-1', ANSWER, 0)
      expect(state.status).toBe(WordleGameStatus.WON)
      expect(state.answer).toBe(ANSWER)
    })

    it('loses on the sixth wrong guess', async () => {
      mockRepo.findByUserAndDate = mock(() =>
        Promise.resolve(makeGame({ guesses: ['кокос', 'кокос', 'кокос', 'кокос', 'кокос'] })),
      )
      mockRepo.appendGuess = mock((_id: string, word: string) =>
        Promise.resolve(
          makeGame({
            guesses: ['кокос', 'кокос', 'кокос', 'кокос', 'кокос', word],
            status: WordleGameStatus.LOST,
          }),
        ),
      )

      const state = await service.makeGuess('user-1', 'птица', NOW)

      expect(state.status).toBe(WordleGameStatus.LOST)
      expect(state.answer).toBe(ANSWER)
    })

    it('rejects guesses after the game is finished', async () => {
      mockRepo.findByUserAndDate = mock(() =>
        Promise.resolve(makeGame({ guesses: [ANSWER], status: WordleGameStatus.WON })),
      )

      await expect(service.makeGuess('user-1', 'кокос', NOW)).rejects.toThrow(
        new BadRequestError('Игра на сегодня уже завершена'),
      )
      expect(mockRepo.appendGuess).not.toHaveBeenCalled()
    })

    it('rejects the guess when a concurrent request already finished the game', async () => {
      mockRepo.appendGuess = mock(() => Promise.resolve(null))
      mockRepo.findByUserAndDate = mock(() =>
        Promise.resolve(makeGame({ status: WordleGameStatus.WON })),
      )

      await expect(service.makeGuess('user-1', 'кокос', NOW)).rejects.toThrow(
        new BadRequestError('Игра на сегодня уже завершена'),
      )
    })

    it('throws ConflictError when a concurrent guess advanced attempts', async () => {
      let calls = 0
      mockRepo.findByUserAndDate = mock(() => {
        calls += 1
        return Promise.resolve(
          calls === 1
            ? makeGame({ guesses: [] })
            : makeGame({ guesses: ['птица'], status: WordleGameStatus.IN_PROGRESS }),
        )
      })
      mockRepo.appendGuess = mock(() => Promise.resolve(null))

      await expect(service.makeGuess('user-1', 'кокос', NOW)).rejects.toThrow(
        new ConflictError('Параллельный ход уже обработан'),
      )
    })

    it('creates a game lazily on the first guess', async () => {
      mockRepo.findByUserAndDate = mock(() => Promise.resolve(null))
      mockRepo.createGame = mock((data: Partial<WordleGameRecord>) =>
        Promise.resolve(makeGame(data)),
      )
      mockRepo.appendGuess = mock((_id: string, word: string) =>
        Promise.resolve(makeGame({ guesses: [word], status: WordleGameStatus.IN_PROGRESS })),
      )

      await service.makeGuess('user-1', 'кокос', NOW)

      expect(mockRepo.createGame).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-1', date: TODAY, answer: ANSWER }),
      )
      expect(mockDictionary.getAnswerForDate).toHaveBeenCalledWith(TODAY)
    })
  })

  describe('getStats', () => {
    it('computes stats from finished games', async () => {
      mockRepo.findFinishedByUser = mock(() =>
        Promise.resolve([
          makeGame({ date: '2026-09-18', guesses: ['кокос'], status: WordleGameStatus.WON }),
          makeGame({ date: '2026-09-19', guesses: ['кокос'], status: WordleGameStatus.LOST }),
        ]),
      )
      mockRepo.findFinishedWithUsers = mock(() => Promise.resolve([]))

      const stats = await service.getStats('user-1', NOW)

      expect(mockRepo.closeStaleGames).not.toHaveBeenCalled()
      expect(stats.played).toBe(2)
      expect(stats.wins).toBe(1)
      expect(stats.winRate).toBe(50)
      expect(stats.avgAttempts).toBe(1)
      expect(stats.distribution).toEqual([1, 0, 0, 0, 0, 0])
      expect(stats.rank).toBeNull()
      expect(stats.totalPlayers).toBe(0)
      expect(stats.history).toHaveLength(14)
      expect(stats.history[13]).toEqual({ date: TODAY, status: 'NONE', attempts: null })
    })

    it('includes the player rank from the leaderboard', async () => {
      mockRepo.findFinishedByUser = mock(() =>
        Promise.resolve([
          makeGame({ date: '2026-09-20', guesses: [ANSWER], status: WordleGameStatus.WON }),
        ]),
      )
      mockRepo.findFinishedWithUsers = mock(() =>
        Promise.resolve([
          {
            game: { date: TODAY, status: WordleGameStatus.WON, attempts: 1 },
            user: {
              id: 'user-2',
              login: 'bob',
              profileImageUrl: '',
              color: '#000',
              avatarFrameId: null,
            },
          },
          {
            game: { date: TODAY, status: WordleGameStatus.LOST, attempts: 1 },
            user: {
              id: 'user-1',
              login: 'lexa',
              profileImageUrl: '',
              color: '#111',
              avatarFrameId: null,
            },
          },
        ]),
      )

      const stats = await service.getStats('user-1', NOW)

      expect(stats.totalPlayers).toBe(2)
      expect(stats.rank).toBe(2)
    })
  })

  describe('getLeaderboard', () => {
    const summaryRow = {
      game: { date: TODAY, status: WordleGameStatus.WON, attempts: 1 },
      user: {
        id: 'user-1',
        login: 'lexa',
        profileImageUrl: 'https://example.com/1.png',
        color: '#123456',
        avatarFrameId: null,
      },
    }
    const row = {
      game: makeGame({ guesses: [ANSWER], status: WordleGameStatus.WON }),
      user: summaryRow.user,
    }

    beforeEach(() => {
      mockRepo.findFinishedWithUsers = mock(() => Promise.resolve([summaryRow]))
      mockRepo.findFinishedWithUsersByDate = mock(() => Promise.resolve([row]))
    })

    it('maps repository rows to the leaderboard', async () => {
      const leaderboard = await service.getLeaderboard(NOW)

      expect(mockRepo.closeStaleGames).not.toHaveBeenCalled()
      expect(leaderboard.winsToday).toBe(1)
      expect(leaderboard.totalGames).toBe(1)
      expect(leaderboard.entries[0]).toMatchObject({
        userId: 'user-1',
        login: 'lexa',
        played: 1,
        wins: 1,
        winRate: 100,
        avgAttempts: 1,
      })
    })

    it('builds the daily leaderboard with color states from finished games of the day', async () => {
      mockRepo.findFinishedWithUsersByDate = mock(() =>
        Promise.resolve([
          {
            game: makeGame({ guesses: ['кокос'], status: WordleGameStatus.LOST }),
            user: {
              id: 'user-2',
              login: 'bob',
              profileImageUrl: '',
              color: '#000',
              avatarFrameId: null,
            },
          },
          {
            game: makeGame({ guesses: [ANSWER], status: WordleGameStatus.WON }),
            user: {
              id: 'user-1',
              login: 'lexa',
              profileImageUrl: '',
              color: '#111',
              avatarFrameId: null,
            },
          },
        ]),
      )

      const leaderboard = await service.getLeaderboard(NOW)

      expect(mockRepo.findFinishedWithUsersByDate).toHaveBeenCalledWith(TODAY)
      expect(leaderboard.today.total).toBe(2)
      expect(leaderboard.today.entries[0]).toEqual({
        userId: 'user-1',
        login: 'lexa',
        profileImageUrl: '',
        color: '#111',
        avatarFrameId: null,
        status: WordleGameStatus.WON,
        attempts: 1,
        guesses: [
          {
            states: [
              WordleLetterState.CORRECT,
              WordleLetterState.CORRECT,
              WordleLetterState.CORRECT,
              WordleLetterState.CORRECT,
              WordleLetterState.CORRECT,
            ],
          },
        ],
      })
      expect(leaderboard.today.entries[1]).toEqual({
        userId: 'user-2',
        login: 'bob',
        profileImageUrl: '',
        color: '#000',
        avatarFrameId: null,
        status: WordleGameStatus.LOST,
        attempts: 1,
        guesses: [
          {
            states: [
              WordleLetterState.ABSENT,
              WordleLetterState.PRESENT,
              WordleLetterState.ABSENT,
              WordleLetterState.PRESENT,
              WordleLetterState.PRESENT,
            ],
          },
        ],
      })
    })

    it('serves the all-time leaderboard from cache within ttl', async () => {
      await service.getLeaderboard(NOW)
      await service.getLeaderboard(new Date(NOW.getTime() + 30_000))

      expect(mockRepo.findFinishedWithUsers).toHaveBeenCalledTimes(1)
    })

    it('recomputes the all-time leaderboard after ttl', async () => {
      await service.getLeaderboard(NOW)
      await service.getLeaderboard(new Date(NOW.getTime() + 61_000))

      expect(mockRepo.findFinishedWithUsers).toHaveBeenCalledTimes(2)
    })

    it('recomputes the all-time leaderboard after a finished game invalidates the cache', async () => {
      await service.getLeaderboard(NOW)

      mockRepo.findByUserAndDate = mock(() => Promise.resolve(makeGame()))
      mockRepo.appendGuess = mock(() =>
        Promise.resolve(makeGame({ guesses: [ANSWER], status: WordleGameStatus.WON })),
      )

      await service.makeGuess('user-1', ANSWER, NOW)
      await service.getLeaderboard(NOW)

      expect(mockRepo.findFinishedWithUsers).toHaveBeenCalledTimes(2)
    })
  })

  describe('runStaleCleanup', () => {
    it('closes stale games for the moscow date', async () => {
      mockRepo.closeStaleGames = mock(() => Promise.resolve(0))

      await service.runStaleCleanup(NOW)

      expect(mockRepo.closeStaleGames).toHaveBeenCalledWith(TODAY)
    })

    it('invalidates the leaderboard cache when games were closed', async () => {
      mockRepo.closeStaleGames = mock(() => Promise.resolve(2))
      const invalidate = spyOn(cache, 'invalidate')

      await service.runStaleCleanup(NOW)

      expect(invalidate).toHaveBeenCalledTimes(1)
    })

    it('keeps the cache when nothing was closed', async () => {
      mockRepo.closeStaleGames = mock(() => Promise.resolve(0))
      const invalidate = spyOn(cache, 'invalidate')

      await service.runStaleCleanup(NOW)

      expect(invalidate).not.toHaveBeenCalled()
    })
  })

  describe('wordle events', () => {
    beforeEach(() => {
      mockRepo.findByUserAndDate = mock(() => Promise.resolve(makeGame()))
    })

    it('emits update-wordle when the guess finishes the game', async () => {
      mockRepo.appendGuess = mock(() =>
        Promise.resolve(makeGame({ guesses: [ANSWER], status: WordleGameStatus.WON })),
      )
      const emit = spyOn(events, 'emit')

      await service.makeGuess('user-1', ANSWER, NOW)

      expect(emit).toHaveBeenCalledWith(WsEvents.UPDATE_WORDLE, {
        date: TODAY,
        userId: 'user-1',
        action: 'finished',
      })
    })

    it('does not emit while the game is in progress', async () => {
      mockRepo.appendGuess = mock((_id: string, word: string) =>
        Promise.resolve(makeGame({ guesses: [word], status: WordleGameStatus.IN_PROGRESS })),
      )
      const emit = spyOn(events, 'emit')

      await service.makeGuess('user-1', 'кокос', NOW)

      expect(emit).not.toHaveBeenCalled()
    })

    it('invalidates the leaderboard cache when the game finishes', async () => {
      mockRepo.appendGuess = mock(() =>
        Promise.resolve(makeGame({ guesses: [ANSWER], status: WordleGameStatus.WON })),
      )
      const invalidate = spyOn(cache, 'invalidate')

      await service.makeGuess('user-1', ANSWER, NOW)

      expect(invalidate).toHaveBeenCalledTimes(1)
    })
  })

  describe('handleUserUpdated', () => {
    it('invalidates the leaderboard cache', () => {
      const invalidate = spyOn(cache, 'invalidate')

      service.handleUserUpdated()

      expect(invalidate).toHaveBeenCalledTimes(1)
    })
  })
})

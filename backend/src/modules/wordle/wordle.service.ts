import crypto from 'node:crypto'
import { WordleGameStatus, WsEvents, type UpdateWordlePayload } from '@gmdb/contract'
import { type WordleGameRecord } from '@backend/modules/wordle/repositories/drizzle-wordle.repository'
import {
  getMoscowDateKey,
  msUntilNextMoscowMidnight,
  shiftDateKey,
} from '@backend/modules/wordle/wordle.date'
import { WORD_PATTERN, normalizeWord } from '@backend/modules/wordle/wordle.dictionary'
import { scoreGuess } from '@backend/modules/wordle/wordle.scoring'
import {
  MAX_ATTEMPTS,
  WORD_LENGTH,
  buildDailyLeaderboard,
  buildHistory,
  buildLeaderboard,
  computeWordleStats,
} from '@backend/modules/wordle/wordle.stats'
import { emitWs } from '@backend/utils/domain-events'
import { BadRequestError, ConflictError } from '@backend/utils/errors'
import type { DrizzleWordleRepository } from '@backend/modules/wordle/repositories/drizzle-wordle.repository'
import type { WordleLeaderboardCache } from '@backend/modules/wordle/wordle-leaderboard.cache'
import type { WordleDictionary } from '@backend/modules/wordle/wordle.dictionary'
import type { WordleLeaderboardResult } from '@backend/modules/wordle/wordle.stats'
import type {
  WordleLeaderboard,
  WordleState,
  WordleStats,
} from '@backend/modules/wordle/wordle.types'
import type { DomainEvents } from '@backend/utils/domain-events'

export class WordleService {
  constructor(
    private readonly repository: DrizzleWordleRepository,
    private readonly dictionary: WordleDictionary,
    private readonly leaderboardCache: WordleLeaderboardCache,
    private readonly eventEmitter: DomainEvents,
  ) {}

  handleUserUpdated(): void {
    this.leaderboardCache.invalidate()
  }

  async runStaleCleanup(now: Date = new Date()): Promise<number> {
    const closed = await this.repository.closeStaleGames(getMoscowDateKey(now))
    if (closed > 0) this.leaderboardCache.invalidate()
    return closed
  }

  async getState(userId: string, now: Date = new Date()): Promise<WordleState> {
    const date = getMoscowDateKey(now)
    const [game, yesterdayAnswer] = await Promise.all([
      this.repository.findByUserAndDate(userId, date),
      this.dictionary.getAnswerForDate(shiftDateKey(date, -1)),
    ])
    return this.buildState(game, date, yesterdayAnswer, now)
  }

  async makeGuess(userId: string, rawWord: string, now: Date = new Date()): Promise<WordleState> {
    const date = getMoscowDateKey(now)

    const word = normalizeWord(rawWord)
    if (!WORD_PATTERN.test(word)) {
      throw new BadRequestError('Слово должно состоять из 5 русских букв')
    }
    if (!(await this.dictionary.isValidWord(word))) {
      throw new BadRequestError('Слово не найдено в словаре')
    }

    let game = await this.repository.findByUserAndDate(userId, date)
    if (!game) {
      game = await this.repository.createGame({
        id: crypto.randomUUID(),
        userId,
        date,
        answer: await this.dictionary.getAnswerForDate(date),
      })
    }

    if (game.status !== WordleGameStatus.IN_PROGRESS) {
      throw new BadRequestError('Игра на сегодня уже завершена')
    }

    const updated = await this.repository.appendGuess(game.id, word, game.guesses.length)
    if (!updated) {
      const latest = await this.repository.findByUserAndDate(userId, date)
      if (
        latest &&
        latest.status === WordleGameStatus.IN_PROGRESS &&
        latest.guesses.length > game.guesses.length
      ) {
        throw new ConflictError('Параллельный ход уже обработан')
      }
      throw new BadRequestError('Игра на сегодня уже завершена')
    }

    if (updated.status !== WordleGameStatus.IN_PROGRESS) {
      this.leaderboardCache.invalidate()
      const payload: UpdateWordlePayload = { date, userId, action: 'finished' }
      emitWs(this.eventEmitter, WsEvents.UPDATE_WORDLE, payload)
    }

    const yesterdayAnswer = await this.dictionary.getAnswerForDate(shiftDateKey(date, -1))
    return this.buildState(updated, date, yesterdayAnswer, now)
  }

  async getStats(userId: string, now: Date = new Date()): Promise<WordleStats> {
    const today = getMoscowDateKey(now)

    const [games, leaderboard] = await Promise.all([
      this.repository.findFinishedByUser(userId),
      this.loadLeaderboard(now),
    ])

    const finished = games.map((game) => ({
      date: game.date,
      status: game.status,
      attempts: game.guesses.length,
    }))

    return {
      ...computeWordleStats(finished, today),
      rank: leaderboard.ranks[userId] ?? null,
      totalPlayers: leaderboard.totalPlayers,
      history: buildHistory(finished, today),
    }
  }

  private loadLeaderboard(now: Date): Promise<WordleLeaderboardResult> {
    const today = getMoscowDateKey(now)

    return this.leaderboardCache.get(now.getTime(), today, async () => {
      const rows = await this.repository.findFinishedWithUsers()
      return buildLeaderboard(
        rows.map(({ game, user }) => ({
          userId: user.id,
          login: user.login,
          profileImageUrl: user.profileImageUrl,
          color: user.color,
          avatarFrameId: user.avatarFrameId,
          date: game.date,
          status: game.status,
          attempts: game.attempts,
        })),
        today,
      )
    })
  }

  async getLeaderboard(now: Date = new Date()): Promise<WordleLeaderboard> {
    const today = getMoscowDateKey(now)

    const [cached, dailyRows] = await Promise.all([
      this.loadLeaderboard(now),
      this.repository.findFinishedWithUsersByDate(today),
    ])

    const winsToday = dailyRows.filter(({ game }) => game.status === WordleGameStatus.WON).length

    return {
      entries: cached.entries,
      totalPlayers: cached.totalPlayers,
      totalGames: cached.totalGames,
      winsToday,
      today: buildDailyLeaderboard(
        dailyRows.map(({ game, user }) => ({
          userId: user.id,
          login: user.login,
          profileImageUrl: user.profileImageUrl,
          color: user.color,
          avatarFrameId: user.avatarFrameId,
          status: game.status,
          attempts: game.guesses.length,
          guesses: game.guesses.map((word) => ({ states: scoreGuess(game.answer, word) })),
        })),
      ),
    }
  }

  private buildState(
    game: WordleGameRecord | null,
    date: string,
    yesterdayAnswer: string,
    now: Date,
  ): WordleState {
    const guesses = game?.guesses ?? []
    const status = game?.status ?? WordleGameStatus.IN_PROGRESS
    const answer = game?.answer ?? null

    return {
      date,
      status,
      attempts: guesses.length,
      maxAttempts: MAX_ATTEMPTS,
      wordLength: WORD_LENGTH,
      guesses: guesses.map((word) => ({ word, states: scoreGuess(answer ?? '', word) })),
      answer: status === WordleGameStatus.IN_PROGRESS ? null : answer,
      yesterdayAnswer,
      msUntilNextWord: msUntilNextMoscowMidnight(now),
    }
  }
}

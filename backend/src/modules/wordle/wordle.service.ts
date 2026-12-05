import crypto from 'node:crypto'
import { WordleGameStatus } from '@backend/enums'
import {
  WsEvents,
  emitWs,
  type UpdateWordlePayload,
} from '@backend/modules/websocket/websocket.events'
import {
  DrizzleWordleRepository,
  type WordleGameRecord,
} from '@backend/modules/wordle/repositories/drizzle-wordle.repository'
import { WordleLeaderboardCache } from '@backend/modules/wordle/wordle-leaderboard.cache'
import {
  getMoscowDateKey,
  msUntilNextMoscowMidnight,
  shiftDateKey,
} from '@backend/modules/wordle/wordle.date'
import {
  WordleDictionary,
  WORD_PATTERN,
  normalizeWord,
} from '@backend/modules/wordle/wordle.dictionary'
import { scoreGuess } from '@backend/modules/wordle/wordle.scoring'
import {
  MAX_ATTEMPTS,
  WORD_LENGTH,
  buildDailyLeaderboard,
  buildHistory,
  buildLeaderboard,
  computeWordleStats,
} from '@backend/modules/wordle/wordle.stats'
import { DomainEvents } from '@backend/utils/domain-events'
import { BadRequestError } from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'
import type {
  WordleLeaderboard,
  WordleState,
  WordleStats,
} from '@backend/modules/wordle/entities/wordle.entity'
import type { WordleLeaderboardResult } from '@backend/modules/wordle/wordle.stats'

const STALE_CLEANUP_INTERVAL_MS = 60 * 60 * 1000

export class WordleService {
  private readonly logger = new Logger(WordleService.name)
  private staleCleanupTimer: ReturnType<typeof setInterval> | null = null

  constructor(
    private readonly repository: DrizzleWordleRepository,
    private readonly dictionary: WordleDictionary,
    private readonly leaderboardCache: WordleLeaderboardCache,
    private readonly eventEmitter: DomainEvents,
  ) {}

  onModuleInit(): void {
    this.runStaleCleanupSilently()
    this.staleCleanupTimer = setInterval(() => {
      this.runStaleCleanupSilently()
    }, STALE_CLEANUP_INTERVAL_MS)
  }

  onModuleDestroy(): void {
    if (this.staleCleanupTimer) clearInterval(this.staleCleanupTimer)
  }

  private runStaleCleanupSilently(): void {
    void this.runStaleCleanup().catch((error) => {
      this.logger.error('Не удалось закрыть устаревшие партии Wordle', error)
    })
  }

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
    const game = await this.repository.findByUserAndDate(userId, date)
    return this.buildState(game, date, now)
  }

  async makeGuess(userId: string, rawWord: string, now: Date = new Date()): Promise<WordleState> {
    const date = getMoscowDateKey(now)

    const word = normalizeWord(rawWord)
    if (!WORD_PATTERN.test(word)) {
      throw new BadRequestError('Слово должно состоять из 5 русских букв')
    }
    if (!this.dictionary.isValidWord(word)) {
      throw new BadRequestError('Слово не найдено в словаре')
    }

    let game = await this.repository.findByUserAndDate(userId, date)
    if (!game) {
      game = await this.repository.createGame({
        id: crypto.randomUUID(),
        userId,
        date,
        answer: this.dictionary.getAnswerForDate(date),
      })
    }

    if (game.status !== WordleGameStatus.IN_PROGRESS) {
      throw new BadRequestError('Игра на сегодня уже завершена')
    }

    const updated = await this.repository.appendGuess(game.id, word)
    if (!updated) {
      throw new BadRequestError('Игра на сегодня уже завершена')
    }

    if (updated.status !== WordleGameStatus.IN_PROGRESS) {
      this.leaderboardCache.invalidate()
      const payload: UpdateWordlePayload = { date, userId, action: 'finished' }
      emitWs(this.eventEmitter, WsEvents.UPDATE_WORDLE, payload)
    }

    return this.buildState(updated, date, now)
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

    return this.leaderboardCache.get(now.getTime(), async () => {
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
          attempts: game.guesses.length,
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

  private buildState(game: WordleGameRecord | null, date: string, now: Date): WordleState {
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
      yesterdayAnswer: this.dictionary.getAnswerForDate(shiftDateKey(date, -1)),
      msUntilNextWord: msUntilNextMoscowMidnight(now),
    }
  }
}

import { WordleGameStatus } from '@backend/enums'
import { getMoscowDateKey } from '@backend/modules/wordle/wordle.date'
import { WORD_PATTERN, normalizeWord } from '@backend/modules/wordle/wordle.dictionary'
import { scoreGuess } from '@backend/modules/wordle/wordle.scoring'
import { MAX_ATTEMPTS, WORD_LENGTH } from '@backend/modules/wordle/wordle.stats'
import { BadRequestError, ServiceUnavailableError } from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'
import { redisSend } from '@backend/utils/redis'
import type { WordlePracticeState } from '@backend/modules/wordle/entities/wordle.entity'
import type { WordleDictionary } from '@backend/modules/wordle/wordle.dictionary'
import type { RedisClient } from 'bun'

export const PRACTICE_KEY_PREFIX = 'wordle:practice'
export const PRACTICE_TTL_SECONDS = 86_400

export interface WordlePracticeSession {
  answer: string
  guesses: string[]
  givenUp?: boolean
  sessionStreak?: number
  sessionSolved?: number
}

export function derivePracticeStatus(
  answer: string,
  guesses: string[],
  givenUp = false,
): WordleGameStatus {
  if (guesses.includes(answer)) return WordleGameStatus.WON
  if (givenUp || guesses.length >= MAX_ATTEMPTS) return WordleGameStatus.LOST
  return WordleGameStatus.IN_PROGRESS
}

export class WordlePracticeService {
  private readonly logger = new Logger(WordlePracticeService.name)

  constructor(
    private readonly redis: RedisClient,
    private readonly dictionary: WordleDictionary,
  ) {}

  async getState(sessionId: string): Promise<WordlePracticeState | null> {
    const session = await this.readSession(sessionId)
    return session ? this.buildState(session) : null
  }

  async start(sessionId: string, now: Date = new Date()): Promise<WordlePracticeState> {
    const [previous, scheduled] = await Promise.all([
      this.readSession(sessionId),
      this.dictionary.getScheduledAnswersFrom(getMoscowDateKey(now)),
    ])
    const excluded = previous ? [...scheduled, previous.answer] : scheduled

    const previousStatus = previous
      ? derivePracticeStatus(previous.answer, previous.guesses, Boolean(previous.givenUp))
      : null
    const abandonedMidRound =
      previousStatus === WordleGameStatus.IN_PROGRESS && (previous?.guesses.length ?? 0) > 0
    const sessionStreak = abandonedMidRound ? 0 : (previous?.sessionStreak ?? 0)
    const sessionSolved = previous?.sessionSolved ?? 0

    const session: WordlePracticeSession = {
      answer: await this.dictionary.getRandomAnswer(excluded),
      guesses: [],
      givenUp: false,
      sessionStreak,
      sessionSolved,
    }
    await this.writeSession(sessionId, session)
    return this.buildState(session)
  }

  async makeGuess(sessionId: string, rawWord: string): Promise<WordlePracticeState> {
    const word = normalizeWord(rawWord)
    if (!WORD_PATTERN.test(word)) {
      throw new BadRequestError('Слово должно состоять из 5 русских букв')
    }
    if (!(await this.dictionary.isValidWord(word))) {
      throw new BadRequestError('Слово не найдено в словаре')
    }

    const session = await this.readSession(sessionId)
    if (!session) throw new BadRequestError('Тренировочная партия не начата')
    if (
      derivePracticeStatus(session.answer, session.guesses, Boolean(session.givenUp)) !==
      WordleGameStatus.IN_PROGRESS
    ) {
      throw new BadRequestError('Тренировочная партия уже завершена')
    }

    // Гонка двух вкладок осознанно принята: режим неучётный, цена — потеря одной догадки.
    session.guesses.push(word)
    const nextStatus = derivePracticeStatus(
      session.answer,
      session.guesses,
      Boolean(session.givenUp),
    )
    if (nextStatus === WordleGameStatus.WON) {
      session.sessionStreak = (session.sessionStreak ?? 0) + 1
      session.sessionSolved = (session.sessionSolved ?? 0) + 1
    } else if (nextStatus === WordleGameStatus.LOST) {
      session.sessionStreak = 0
    }

    await this.writeSession(sessionId, session)
    return this.buildState(session)
  }

  async giveUp(sessionId: string): Promise<WordlePracticeState> {
    const session = await this.readSession(sessionId)
    if (!session) throw new BadRequestError('Тренировочная партия не начата')
    if (
      derivePracticeStatus(session.answer, session.guesses, Boolean(session.givenUp)) !==
      WordleGameStatus.IN_PROGRESS
    ) {
      return this.buildState(session)
    }

    session.givenUp = true
    session.sessionStreak = 0
    await this.writeSession(sessionId, session)
    return this.buildState(session)
  }

  private buildState(session: WordlePracticeSession): WordlePracticeState {
    const status = derivePracticeStatus(session.answer, session.guesses, Boolean(session.givenUp))

    return {
      status,
      attempts: session.guesses.length,
      maxAttempts: MAX_ATTEMPTS,
      wordLength: WORD_LENGTH,
      guesses: session.guesses.map((word) => ({
        word,
        states: scoreGuess(session.answer, word),
      })),
      answer: status === WordleGameStatus.IN_PROGRESS ? null : session.answer,
      sessionStreak: session.sessionStreak ?? 0,
      sessionSolved: session.sessionSolved ?? 0,
    }
  }

  private key(sessionId: string): string {
    return `${PRACTICE_KEY_PREFIX}:${sessionId}`
  }

  private async readSession(sessionId: string): Promise<WordlePracticeSession | null> {
    let raw: unknown
    try {
      raw = await redisSend(this.redis, 'GET', [this.key(sessionId)])
    } catch (error) {
      this.logger.warn(`Redis unavailable while reading Wordle practice session: ${String(error)}`)
      throw new ServiceUnavailableError('Тренировка временно недоступна')
    }
    if (typeof raw !== 'string') return null

    try {
      const parsed = JSON.parse(raw) as Partial<WordlePracticeSession>
      if (typeof parsed.answer !== 'string' || !Array.isArray(parsed.guesses)) {
        this.logger.warn(`Corrupted Wordle practice session: ${this.key(sessionId)}`)
        return null
      }
      const guesses = parsed.guesses.filter((word): word is string => typeof word === 'string')
      const sessionStreak =
        typeof parsed.sessionStreak === 'number' && parsed.sessionStreak >= 0
          ? parsed.sessionStreak
          : 0
      const sessionSolved =
        typeof parsed.sessionSolved === 'number' && parsed.sessionSolved >= 0
          ? parsed.sessionSolved
          : 0
      return {
        answer: parsed.answer,
        guesses,
        givenUp: Boolean(parsed.givenUp),
        sessionStreak,
        sessionSolved,
      }
    } catch {
      this.logger.warn(`Corrupted Wordle practice session: ${this.key(sessionId)}`)
      return null
    }
  }

  private async writeSession(sessionId: string, session: WordlePracticeSession): Promise<void> {
    try {
      await redisSend(this.redis, 'SET', [
        this.key(sessionId),
        JSON.stringify(session),
        'EX',
        String(PRACTICE_TTL_SECONDS),
      ])
    } catch (error) {
      this.logger.warn(`Redis unavailable while saving Wordle practice session: ${String(error)}`)
      throw new ServiceUnavailableError('Тренировка временно недоступна')
    }
  }
}

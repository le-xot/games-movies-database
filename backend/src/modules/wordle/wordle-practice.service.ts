import { WordleGameStatus } from '@backend/enums'
import { getMoscowDateKey, shiftDateKey } from '@backend/modules/wordle/wordle.date'
import {
  WordleDictionary,
  WORD_PATTERN,
  normalizeWord,
} from '@backend/modules/wordle/wordle.dictionary'
import { scoreGuess } from '@backend/modules/wordle/wordle.scoring'
import { MAX_ATTEMPTS, WORD_LENGTH } from '@backend/modules/wordle/wordle.stats'
import { BadRequestError } from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'
import { RedisClient } from 'bun'
import type { WordlePracticeState } from '@backend/modules/wordle/entities/wordle.entity'

export const PRACTICE_KEY_PREFIX = 'wordle:practice'
export const PRACTICE_TTL_SECONDS = 86_400
/** Практика не должна спойлерить слово дня: исключаем ответы сегодня и ближайших двух недель. */
export const PRACTICE_SPOILER_WINDOW_DAYS = 14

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
    const previous = await this.readSession(sessionId)
    const excluded = this.getUpcomingAnswers(getMoscowDateKey(now))
    if (previous) excluded.push(previous.answer)

    const previousStatus = previous
      ? derivePracticeStatus(previous.answer, previous.guesses, Boolean(previous.givenUp))
      : null
    const abandonedMidRound =
      previousStatus === WordleGameStatus.IN_PROGRESS && (previous?.guesses.length ?? 0) > 0
    const sessionStreak = abandonedMidRound ? 0 : (previous?.sessionStreak ?? 0)
    const sessionSolved = previous?.sessionSolved ?? 0

    const session: WordlePracticeSession = {
      answer: this.dictionary.getRandomAnswer(excluded),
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
    if (!this.dictionary.isValidWord(word)) {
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

  private getUpcomingAnswers(today: string): string[] {
    return Array.from({ length: PRACTICE_SPOILER_WINDOW_DAYS }, (_, offset) =>
      this.dictionary.getAnswerForDate(shiftDateKey(today, offset)),
    )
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
    const raw = await this.redis.send('GET', [this.key(sessionId)])
    if (typeof raw !== 'string') return null

    try {
      const parsed = JSON.parse(raw) as Partial<WordlePracticeSession>
      if (typeof parsed.answer !== 'string' || !Array.isArray(parsed.guesses)) {
        this.logger.warn(`Повреждённая тренировочная сессия Wordle: ${this.key(sessionId)}`)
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
      this.logger.warn(`Повреждённая тренировочная сессия Wordle: ${this.key(sessionId)}`)
      return null
    }
  }

  private async writeSession(sessionId: string, session: WordlePracticeSession): Promise<void> {
    await this.redis.send('SET', [
      this.key(sessionId),
      JSON.stringify(session),
      'EX',
      String(PRACTICE_TTL_SECONDS),
    ])
  }
}

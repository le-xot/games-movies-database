import crypto from 'node:crypto'
import { WordleGameStatus, WordleHistoryStatus, WordleLetterState } from '@gmdb/contract'
import { Value } from '@sinclair/typebox/value'
import { Elysia, t } from 'elysia'
import {
  readCookie,
  requireAuthenticated,
  requireRole,
  resolveUser,
  USER_ROLES,
  type Authenticator,
} from '@backend/gateway/auth'
import { serializeCookie } from '@backend/gateway/cookies'
import { publicErrors, standardErrors } from '@backend/gateway/errors'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { BadRequestError } from '@backend/utils/errors'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

const wordleGameStatusSchema = t.Enum(WordleGameStatus)
const wordleLetterStateSchema = t.Enum(WordleLetterState)
const wordleHistoryStatusSchema = t.Enum(WordleHistoryStatus)

const WordleGuessDTO = t.Object({
  word: t.String(),
})

const wordleGuessStateSchema = t.Object({
  word: t.String(),
  states: t.Array(wordleLetterStateSchema),
})

const WordleDailyGuessDTO = t.Object({
  states: t.Array(wordleLetterStateSchema),
})

const WordleStateDTO = t.Object({
  date: t.String(),
  status: wordleGameStatusSchema,
  attempts: t.Number(),
  maxAttempts: t.Number(),
  wordLength: t.Number(),
  guesses: t.Array(wordleGuessStateSchema),
  answer: t.Nullable(t.String()),
  yesterdayAnswer: t.String(),
  msUntilNextWord: t.Number(),
})

const WordleHistoryDayDTO = t.Object({
  date: t.String(),
  status: wordleHistoryStatusSchema,
  attempts: t.Nullable(t.Number()),
})

const WordleStatsDTO = t.Object({
  played: t.Number(),
  wins: t.Number(),
  winRate: t.Number(),
  avgAttempts: t.Number(),
  currentStreak: t.Number(),
  maxStreak: t.Number(),
  distribution: t.Array(t.Number()),
  totalPlayers: t.Number(),
  rank: t.Nullable(t.Number()),
  history: t.Array(WordleHistoryDayDTO),
})

const WordleLeaderboardEntryDTO = t.Object({
  userId: t.String(),
  login: t.String(),
  profileImageUrl: t.String(),
  color: t.String(),
  avatarFrameId: t.Nullable(t.String()),
  played: t.Number(),
  wins: t.Number(),
  winRate: t.Number(),
  avgAttempts: t.Number(),
  currentStreak: t.Number(),
  maxStreak: t.Number(),
})

const WordleDailyLeaderboardEntryDTO = t.Object({
  userId: t.String(),
  login: t.String(),
  profileImageUrl: t.String(),
  color: t.String(),
  avatarFrameId: t.Nullable(t.String()),
  status: wordleGameStatusSchema,
  attempts: t.Number(),
  guesses: t.Array(WordleDailyGuessDTO),
})

const WordleDailyLeaderboardDTO = t.Object({
  entries: t.Array(WordleDailyLeaderboardEntryDTO),
  total: t.Number(),
})

const WordleLeaderboardDTO = t.Object({
  entries: t.Array(WordleLeaderboardEntryDTO),
  totalPlayers: t.Number(),
  totalGames: t.Number(),
  winsToday: t.Number(),
  today: WordleDailyLeaderboardDTO,
})

const wordlePracticeStateSchema = t.Object({
  status: wordleGameStatusSchema,
  attempts: t.Number(),
  maxAttempts: t.Number(),
  wordLength: t.Number(),
  guesses: t.Array(wordleGuessStateSchema),
  answer: t.Nullable(t.String()),
  sessionStreak: t.Number(),
  sessionSolved: t.Number(),
})

const WordleNotificationsStatusDTO = t.Object({
  available: t.Boolean(),
  connected: t.Boolean(),
  morningEnabled: t.Boolean(),
  morningTime: t.String(),
  eveningEnabled: t.Boolean(),
  eveningTime: t.String(),
  telegramUsername: t.Nullable(t.String()),
})

const WordleNotificationsUpdateDTO = t.Object({
  morningEnabled: t.Optional(t.Boolean()),
  eveningEnabled: t.Optional(t.Boolean()),
  morningTime: t.Optional(t.String()),
  eveningTime: t.Optional(t.String()),
})

export const wordleModels = {
  WordleGameStatus: wordleGameStatusSchema,
  WordleLetterState: wordleLetterStateSchema,
  WordleHistoryStatus: wordleHistoryStatusSchema,
  WordleGuessDTO,
  WordleGuessStateDTO: wordleGuessStateSchema,
  WordleDailyGuessDTO,
  WordleStateDTO,
  WordleHistoryDayDTO,
  WordleStatsDTO,
  WordleLeaderboardEntryDTO,
  WordleDailyLeaderboardEntryDTO,
  WordleDailyLeaderboardDTO,
  WordleLeaderboardDTO,
  WordlePracticeStateDTO: wordlePracticeStateSchema,
}

export const wordleNotificationModels = {
  WordleNotificationsStatusDTO,
  WordleNotificationsUpdateDTO,
}

export type WordleGuessState = typeof wordleGuessStateSchema.static
export type WordleState = typeof WordleStateDTO.static
export type WordleStats = typeof WordleStatsDTO.static
export type WordleLeaderboard = typeof WordleLeaderboardDTO.static
export type WordlePracticeState = typeof wordlePracticeStateSchema.static
export type WordleNotificationStatus = typeof WordleNotificationsStatusDTO.static
export type WordleNotificationUpdate = typeof WordleNotificationsUpdateDTO.static

export interface WordleServicePort {
  getState(userId: string): Promise<WordleState>
  makeGuess(userId: string, word: string): Promise<WordleState>
  getStats(userId: string): Promise<WordleStats>
  getLeaderboard(): Promise<WordleLeaderboard>
  getPracticeState(sessionId: string): Promise<WordlePracticeState | null>
  startPractice(sessionId: string): Promise<WordlePracticeState>
  makePracticeGuess(sessionId: string, word: string): Promise<WordlePracticeState>
  giveUpPractice(sessionId: string): Promise<WordlePracticeState>
}

export interface WordleNotificationsPort {
  getStatus(userId: string): Promise<WordleNotificationStatus>
  updateSettings(userId: string, input: WordleNotificationUpdate): Promise<WordleNotificationStatus>
}

export interface WordleRouteDeps {
  wordle: WordleServicePort
  wordleNotifications: WordleNotificationsPort
  auth: Authenticator
  rateLimit: RateLimiter
}

const PRACTICE_GUEST_COOKIE = 'wordle_practice_sid'
const PRACTICE_GUEST_TTL_SECONDS = 86_400
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isSecureRequest(request: Request): boolean {
  return request.url.startsWith('https://') || request.headers.get('x-forwarded-proto') === 'https'
}

export function wordleRoutes({ wordle, wordleNotifications, auth, rateLimit }: WordleRouteDeps) {
  const limit = rateLimitGuard(rateLimit)

  const requirePlayer = async (request: Request) =>
    await requireAuthenticated(auth, request, USER_ROLES)

  const resolvePracticeSession = async (
    request: Request,
    createIfMissing: boolean,
  ): Promise<{ sessionId: string; setCookie: string | null } | null> => {
    const user = await resolveUser(auth, request)
    if (user) {
      requireRole(user, USER_ROLES)
      return { sessionId: user.id, setCookie: null }
    }

    const existing = readCookie(request.headers.get('cookie'), PRACTICE_GUEST_COOKIE)
    if (existing && UUID_PATTERN.test(existing)) {
      return { sessionId: `guest:${existing}`, setCookie: null }
    }

    if (!createIfMissing) return null

    const sid = crypto.randomUUID()
    const setCookie = serializeCookie(PRACTICE_GUEST_COOKIE, sid, {
      path: '/',
      maxAge: PRACTICE_GUEST_TTL_SECONDS,
      httpOnly: true,
      sameSite: 'lax',
      secure: isSecureRequest(request),
    })

    return { sessionId: `guest:${sid}`, setCookie }
  }

  return new Elysia({ name: 'wordle' })
    .get(
      '/wordle/state',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)

        return await wordle.getState((await requirePlayer(ctx.request)).id)
      },
      {
        response: { 200: WordleStateDTO, ...standardErrors() },
      },
    )
    .post(
      '/wordle/guess',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)

        return await wordle.makeGuess((await requirePlayer(ctx.request)).id, ctx.body.word)
      },
      {
        body: WordleGuessDTO,
        response: { 200: WordleStateDTO, ...standardErrors() },
      },
    )
    .get(
      '/wordle/stats',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)

        return await wordle.getStats((await requirePlayer(ctx.request)).id)
      },
      {
        response: { 200: WordleStatsDTO, ...standardErrors() },
      },
    )
    .get(
      '/wordle/leaderboard',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)

        return await wordle.getLeaderboard()
      },
      {
        response: { 200: WordleLeaderboardDTO, ...publicErrors() },
      },
    )
    .get(
      '/wordle/practice',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)

        const session = await resolvePracticeSession(ctx.request, false)
        const state = session ? await wordle.getPracticeState(session.sessionId) : null

        if (state === null) {
          return new Response('null', { headers: { 'content-type': 'application/json' } })
        }

        const cleaned = Value.Clean(wordlePracticeStateSchema, structuredClone(state))
        if (!Value.Check(wordlePracticeStateSchema, cleaned)) {
          throw new Error('Invalid WordlePracticeState response')
        }
        return Response.json(cleaned)
      },
      {
        response: {
          200: t.Nullable(wordlePracticeStateSchema),
          ...publicErrors(),
        },
      },
    )
    .post(
      '/wordle/practice',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.wordlePractice)

        const session = await resolvePracticeSession(ctx.request, true)
        if (!session) throw new BadRequestError('Не удалось создать тренировочную сессию')
        if (session.setCookie) ctx.set.headers['set-cookie'] = session.setCookie

        return await wordle.startPractice(session.sessionId)
      },
      {
        response: { 200: wordlePracticeStateSchema, ...standardErrors() },
      },
    )
    .post(
      '/wordle/practice/guess',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.wordlePractice)

        const session = await resolvePracticeSession(ctx.request, false)
        if (!session) throw new BadRequestError('Тренировочная партия не начата')

        return await wordle.makePracticeGuess(session.sessionId, ctx.body.word)
      },
      {
        body: WordleGuessDTO,
        response: { 200: wordlePracticeStateSchema, ...standardErrors() },
      },
    )
    .post(
      '/wordle/practice/give-up',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.wordlePractice)

        const session = await resolvePracticeSession(ctx.request, false)
        if (!session) throw new BadRequestError('Тренировочная партия не начата')

        return await wordle.giveUpPractice(session.sessionId)
      },
      {
        response: { 200: wordlePracticeStateSchema, ...standardErrors() },
      },
    )
    .get(
      '/wordle/notifications',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)

        return await wordleNotifications.getStatus((await requirePlayer(ctx.request)).id)
      },
      {
        response: { 200: WordleNotificationsStatusDTO, ...standardErrors() },
      },
    )
    .patch(
      '/wordle/notifications',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)

        return await wordleNotifications.updateSettings(
          (await requirePlayer(ctx.request)).id,
          ctx.body,
        )
      },
      {
        body: WordleNotificationsUpdateDTO,
        response: { 200: WordleNotificationsStatusDTO, ...standardErrors() },
      },
    )
}

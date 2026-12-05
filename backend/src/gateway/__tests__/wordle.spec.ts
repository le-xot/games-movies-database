import { describe, expect, it, mock } from 'bun:test'
import { createTestGateway } from '@backend/__tests__/helpers/gateway-stub'
import type { GatewayUser } from '@backend/gateway/auth'
import type { WordleGuessState, WordleServicePort } from '@backend/gateway/wordle'

const USER: GatewayUser = {
  id: 'user-1',
  login: 'le-xot',
  role: 'USER',
  profileImageUrl: '',
  color: '#000000',
  hasCustomAvatar: false,
  avatarFrameId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
}

const STATE = {
  date: '2026-03-01',
  status: 'IN_PROGRESS' as const,
  attempts: 1,
  maxAttempts: 6,
  wordLength: 5,
  guesses: [
    {
      word: 'слово',
      states: ['CORRECT', 'PRESENT', 'ABSENT', 'ABSENT', 'ABSENT'] as WordleGuessState['states'],
    },
  ],
  answer: null,
  yesterdayAnswer: 'ковер',
  msUntilNextWord: 1000,
}

const PRACTICE = {
  status: 'IN_PROGRESS' as const,
  attempts: 0,
  maxAttempts: 6,
  wordLength: 5,
  guesses: [],
  answer: null,
  sessionStreak: 0,
  sessionSolved: 0,
}

function build(options: { user?: GatewayUser | null; practice?: unknown } = {}) {
  const makeGuess = mock(async () => STATE)
  const startPractice = mock(async () => PRACTICE)
  const giveUpPractice = mock(async () => ({
    ...PRACTICE,
    status: 'LOST' as const,
    answer: 'слово',
  }))
  const gateway = createTestGateway({
    auth: { resolve: async () => options.user ?? null },
    wordle: {
      getState: async () => STATE,
      makeGuess: makeGuess as WordleServicePort['makeGuess'],
      getStats: async () => {
        throw new Error('getStats не заглушен')
      },
      getLeaderboard: async () => {
        throw new Error('getLeaderboard не заглушен')
      },
      getPracticeState: async () => (options.practice ?? null) as never,
      startPractice: startPractice as WordleServicePort['startPractice'],
      makePracticeGuess: async () => PRACTICE,
      giveUpPractice: giveUpPractice as WordleServicePort['giveUpPractice'],
    },
  })

  return { gateway, makeGuess, startPractice, giveUpPractice }
}

function request(path: string, init: RequestInit = {}, cookie = true) {
  return new Request(`http://localhost${path}`, {
    ...init,
    headers: { ...(cookie ? { cookie: 'token=jwt' } : {}), ...(init.headers ?? {}) },
  })
}

describe('wordle', () => {
  it('rejects the state request without a session', async () => {
    const response = await build().gateway.handle(request('/wordle/state', {}, false))

    expect(response.status).toBe(401)
  })

  it('returns the daily state', async () => {
    const response = await build({ user: USER }).gateway.handle(request('/wordle/state'))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(STATE)
  })

  it('passes the guess word to the domain', async () => {
    const { gateway, makeGuess } = build({ user: USER })

    const response = await gateway.handle(
      request('/wordle/guess', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ word: 'слово' }),
      }),
    )

    expect(response.status).toBe(200)
    expect(makeGuess).toHaveBeenCalledWith(USER.id, 'слово')
  })

  it('rejects a guess without a word', async () => {
    const response = await build({ user: USER }).gateway.handle(
      request('/wordle/guess', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      }),
    )

    expect(response.status).toBe(400)
  })

  it('serves null when there is no practice session', async () => {
    const response = await build({ user: USER }).gateway.handle(request('/wordle/practice'))

    expect(response.status).toBe(200)
    expect(await response.json()).toBeNull()
  })

  it('serves an existing practice session', async () => {
    const response = await build({ user: USER, practice: PRACTICE }).gateway.handle(
      request('/wordle/practice'),
    )

    expect(await response.json()).toEqual(PRACTICE)
  })

  it('starts a guest practice session and issues a session cookie', async () => {
    const { gateway, startPractice } = build()

    const response = await gateway.handle(request('/wordle/practice', { method: 'POST' }, false))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(PRACTICE)
    expect(response.headers.get('set-cookie')).toContain('wordle_practice_sid=')
    expect(startPractice).toHaveBeenCalledWith(expect.stringMatching(/^guest:[0-9a-f-]+$/i))
  })

  it('reveals the practice answer on give-up', async () => {
    const { gateway, giveUpPractice } = build({ user: USER })

    const response = await gateway.handle(request('/wordle/practice/give-up', { method: 'POST' }))

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ status: 'LOST', answer: 'слово' })
    expect(giveUpPractice).toHaveBeenCalledWith(USER.id)
  })

  it('updates notification times and flags via PATCH', async () => {
    const updateSettings = mock(async () => ({
      available: true,
      connected: true,
      telegramUsername: 'ivan',
      morningEnabled: true,
      eveningEnabled: false,
      morningTime: '09:30',
      eveningTime: '21:45',
    }))
    const gateway = createTestGateway({
      auth: { resolve: async () => USER },
      wordleNotifications: {
        getStatus: async () => {
          throw new Error('getStatus не заглушен')
        },
        updateSettings,
        createLink: async () => ({ url: '' }),
        disconnect: async () => {},
      },
    })

    const response = await gateway.handle(
      request('/wordle/notifications', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          eveningEnabled: false,
          morningTime: '09:30',
          eveningTime: '21:45',
        }),
      }),
    )

    expect(response.status).toBe(200)
    expect(updateSettings).toHaveBeenCalledWith(USER.id, {
      eveningEnabled: false,
      morningTime: '09:30',
      eveningTime: '21:45',
    })
    expect(await response.json()).toMatchObject({
      morningTime: '09:30',
      eveningTime: '21:45',
      eveningEnabled: false,
    })
  })

  it('disconnects notifications and answers ok', async () => {
    const response = await build({ user: USER }).gateway.handle(
      request('/wordle/notifications', { method: 'DELETE' }),
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
  })
})

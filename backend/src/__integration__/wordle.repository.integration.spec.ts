import { expect, it } from 'bun:test'
import crypto from 'node:crypto'
import { wordleDailyWords, wordleGames, wordleWords } from '@gmdb/database/schema'
import { DrizzleWordleDictionaryRepository } from '@backend/modules/wordle/repositories/drizzle-wordle-dictionary.repository'
import { DrizzleWordleRepository } from '@backend/modules/wordle/repositories/drizzle-wordle.repository'
import { seedUser } from './helpers/fixtures'
import { setupIntegrationSuite } from './helpers/suite'
import type { DrizzleService } from '@backend/database/drizzle.service'

const WRONG_GUESSES = ['ййййй', 'ццццц', 'ууууу', 'ккккк', 'еееее', 'ннннн']

setupIntegrationSuite('Wordle repositories (integration)', ({ db }) => {
  const repository = new DrizzleWordleRepository({ db } as unknown as DrizzleService)
  const dictionaryRepo = new DrizzleWordleDictionaryRepository({ db } as unknown as DrizzleService)

  it('creates a game with defaults and returns the existing one on conflict', async () => {
    const user = await seedUser(db, 'player')
    const id = crypto.randomUUID()

    const created = await repository.createGame({
      id,
      userId: user.id,
      date: '2026-09-29',
      answer: 'манго',
    })

    expect(created.id).toBe(id)
    expect(created.guesses).toEqual([])
    expect(created.status).toBe('IN_PROGRESS')

    const conflict = await repository.createGame({
      id: crypto.randomUUID(),
      userId: user.id,
      date: '2026-09-29',
      answer: 'другое',
    })
    expect(conflict.id).toBe(id)
    expect(conflict.answer).toBe('манго')
  })

  it('marks WON on a correct guess and appends guesses', async () => {
    const user = await seedUser(db, 'player')
    const game = await repository.createGame({
      id: crypto.randomUUID(),
      userId: user.id,
      date: '2026-09-29',
      answer: 'манго',
    })

    const first = await repository.appendGuess(game.id, 'ййййй')
    expect(first?.status).toBe('IN_PROGRESS')
    expect(first?.guesses).toEqual(['ййййй'])

    const won = await repository.appendGuess(game.id, 'манго')
    expect(won?.status).toBe('WON')
    expect(won?.guesses).toEqual(['ййййй', 'манго'])
  })

  it('marks LOST after the maximum attempts and rejects further guesses', async () => {
    const user = await seedUser(db, 'player')
    const game = await repository.createGame({
      id: crypto.randomUUID(),
      userId: user.id,
      date: '2026-09-29',
      answer: 'манго',
    })

    for (const guess of WRONG_GUESSES) {
      await repository.appendGuess(game.id, guess)
    }

    const lost = await repository.findByUserAndDate(user.id, '2026-09-29')
    expect(lost?.status).toBe('LOST')
    expect(lost?.guesses).toHaveLength(6)
    expect(await repository.appendGuess(game.id, 'манго')).toBeNull()
  })

  it('closes only stale in-progress games', async () => {
    const user = await seedUser(db, 'player')
    await repository.createGame({
      id: crypto.randomUUID(),
      userId: user.id,
      date: '2026-09-28',
      answer: 'манго',
    })
    await repository.createGame({
      id: crypto.randomUUID(),
      userId: user.id,
      date: '2026-09-29',
      answer: 'манго',
    })
    const [finishedStale] = await db
      .insert(wordleGames)
      .values({
        id: crypto.randomUUID(),
        userId: user.id,
        date: '2026-09-27',
        answer: 'манго',
        status: 'WON',
        guesses: ['манго'],
      })
      .returning()
    if (!finishedStale) throw new Error('seed failed')

    const closed = await repository.closeStaleGames('2026-09-29')

    expect(closed).toBe(1)
    expect((await repository.findByUserAndDate(user.id, '2026-09-28'))?.status).toBe('LOST')
    expect((await repository.findByUserAndDate(user.id, '2026-09-29'))?.status).toBe('IN_PROGRESS')
    expect((await repository.findByUserAndDate(user.id, '2026-09-27'))?.status).toBe('WON')
  })

  it('lists finished games with users and counts wins by date', async () => {
    const winner = await seedUser(db, 'winner')
    const loser = await seedUser(db, 'loser')
    const won = await repository.createGame({
      id: crypto.randomUUID(),
      userId: winner.id,
      date: '2026-09-29',
      answer: 'манго',
    })
    await repository.appendGuess(won.id, 'манго')
    const inProgress = await repository.createGame({
      id: crypto.randomUUID(),
      userId: loser.id,
      date: '2026-09-29',
      answer: 'манго',
    })

    expect((await repository.findFinishedByUser(winner.id)).map((game) => game.id)).toEqual([
      won.id,
    ])
    expect((await repository.findFinishedByUser(loser.id)).map((game) => game.id)).toEqual([])

    const withUsers = await repository.findFinishedWithUsers()
    expect(
      withUsers.map((row) => ({ login: row.user.login, attempts: row.game.attempts })),
    ).toEqual([{ login: 'winner', attempts: 1 }])

    const byDate = await repository.findFinishedWithUsersByDate('2026-09-29')
    expect(byDate.map((row) => row.game.id)).toEqual([won.id])

    expect(await repository.findByUserAndDate(loser.id, '2026-09-29')).not.toBeNull()
    expect(inProgress.status).toBe('IN_PROGRESS')
  })

  it('allows only one concurrent appendGuess for the same expectedAttempts', async () => {
    const user = await seedUser(db, 'race-player')
    const game = await repository.createGame({
      id: crypto.randomUUID(),
      userId: user.id,
      date: '2026-09-29',
      answer: 'манго',
    })

    const [a, b] = await Promise.all([
      repository.appendGuess(game.id, 'ййййй', 0),
      repository.appendGuess(game.id, 'ццццц', 0),
    ])

    const winners = [a, b].filter((row) => row !== null)
    expect(winners).toHaveLength(1)
    expect(winners[0]?.guesses).toHaveLength(1)
    expect((await repository.findByUserAndDate(user.id, '2026-09-29'))?.guesses).toHaveLength(1)
  })

  it('serializes concurrent createGame calls for the same user and date', async () => {
    const user = await seedUser(db, 'concurrent')

    const [first, second] = await Promise.all([
      repository.createGame({
        id: crypto.randomUUID(),
        userId: user.id,
        date: '2026-09-30',
        answer: 'манго',
      }),
      repository.createGame({
        id: crypto.randomUUID(),
        userId: user.id,
        date: '2026-09-30',
        answer: 'манго',
      }),
    ])

    expect(first.id).toBe(second.id)
    expect(await db.select().from(wordleGames)).toHaveLength(1)
  })

  it('loads enabled words and atomically claims daily words without race duplicates', async () => {
    await db.insert(wordleWords).values([
      { word: 'слово', isAnswer: true, enabled: true },
      { word: 'кокос', isAnswer: true, enabled: true },
      { word: 'птица', isAnswer: false, enabled: true },
      { word: 'запре', isAnswer: true, enabled: false },
    ])

    const enabled = await dictionaryRepo.findEnabledWords()
    expect(enabled.map((entry) => entry.word).sort()).toEqual(['кокос', 'птица', 'слово'])

    expect(await dictionaryRepo.findDailyWord('2026-10-01')).toBeNull()

    const [a, b] = await Promise.all([
      dictionaryRepo.claimDailyWord('2026-10-01', 'слово'),
      dictionaryRepo.claimDailyWord('2026-10-01', 'кокос'),
    ])

    expect(a).toBe(b)
    expect(['слово', 'кокос']).toContain(a)
    expect(await dictionaryRepo.findDailyWord('2026-10-01')).toBe(a)
    expect(await dictionaryRepo.findAllDailyWords()).toEqual([{ date: '2026-10-01', word: a }])
    expect(await db.select().from(wordleDailyWords)).toHaveLength(1)
  })
})

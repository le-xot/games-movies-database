import { expect, it } from 'bun:test'
import crypto from 'node:crypto'
import { recordRatings, records } from '@gmdb/database/schema'
import { DrizzleStatsRepository } from '@backend/modules/stats/repositories/drizzle-stats.repository'
import { seedRecord, seedUser } from './helpers/fixtures'
import { setupIntegrationSuite } from './helpers/suite'
import type { DrizzleService } from '@backend/database/drizzle.service'

setupIntegrationSuite('DrizzleStatsRepository (integration)', ({ db }) => {
  const repository = new DrizzleStatsRepository({ db } as unknown as DrizzleService)

  it('returns empty breakdowns for an empty database', async () => {
    expect(await repository.getRecordsStats()).toEqual({
      total: 0,
      byGenre: [],
      byStatus: [],
      byGrade: [],
      byFriendsGrade: [],
      byFriendsGenreGrade: [],
      byGenreStatus: [],
      byGenreGrade: [],
    })
  })

  it('aggregates all record and friends breakdowns via GROUPING SETS within scope', async () => {
    const voter1 = await seedUser(db, 'genre-voter-1')
    const voter2 = await seedUser(db, 'genre-voter-2')
    const [game, movie, anime, suggestion, movieNullStatus, noGenre] = await db
      .insert(records)
      .values([
        seedRecord({ title: 'Game done', genre: 'GAME', status: 'DONE', grade: 'LIKE' }),
        seedRecord({ title: 'Movie progress', genre: 'MOVIE', status: 'PROGRESS', grade: 'LIKE' }),
        seedRecord({ title: 'Anime excluded', genre: 'ANIME', status: 'NOTINTERESTED' }),
        seedRecord({
          title: 'Suggestion excluded',
          type: 'SUGGESTION',
          genre: 'GAME',
          status: 'DONE',
        }),
        seedRecord({ title: 'Movie null status', genre: 'MOVIE', status: null }),
        seedRecord({ title: 'No genre', genre: null, status: 'DONE' }),
      ])
      .returning()
    if (!game || !movie || !anime || !suggestion || !movieNullStatus || !noGenre) {
      throw new Error('seed failed')
    }

    await db.insert(recordRatings).values([
      { id: crypto.randomUUID(), userId: voter1.id, recordId: game.id, grade: 'RECOMMEND' },
      { id: crypto.randomUUID(), userId: voter2.id, recordId: game.id, grade: 'RECOMMEND' },
      { id: crypto.randomUUID(), userId: voter1.id, recordId: movie.id, grade: 'LIKE' },
      { id: crypto.randomUUID(), userId: voter1.id, recordId: anime.id, grade: 'DISLIKE' },
      { id: crypto.randomUUID(), userId: voter1.id, recordId: suggestion.id, grade: 'BEER' },
      { id: crypto.randomUUID(), userId: voter2.id, recordId: noGenre.id, grade: 'LIKE' },
    ])

    expect(await repository.getRecordsStats()).toEqual({
      total: 4,
      byGenre: [
        { genre: 'GAME', count: 1 },
        { genre: 'MOVIE', count: 2 },
      ],
      byStatus: [
        { status: 'DONE', count: 2 },
        { status: 'PROGRESS', count: 1 },
      ],
      byGrade: [{ grade: 'LIKE', count: 2 }],
      byFriendsGrade: [
        { grade: 'LIKE', count: 2 },
        { grade: 'RECOMMEND', count: 2 },
      ],
      byFriendsGenreGrade: [
        { genre: 'GAME', grade: 'RECOMMEND', count: 2 },
        { genre: 'MOVIE', grade: 'LIKE', count: 1 },
      ],
      byGenreStatus: [
        { genre: 'GAME', status: 'DONE', count: 1 },
        { genre: 'MOVIE', status: 'PROGRESS', count: 1 },
      ],
      byGenreGrade: [
        { genre: 'GAME', grade: 'LIKE', count: 1 },
        { genre: 'MOVIE', grade: 'LIKE', count: 1 },
      ],
    })
  })
})

import { expect, it } from 'bun:test'
import crypto from 'node:crypto'
import {
  limits,
  recordRatings,
  records,
  suggestionOwnerships,
  suggestionRules,
} from '@gmdb/database/schema'
import { eq } from 'drizzle-orm'
import { DrizzleSuggestionRepository } from '@backend/modules/suggestion/repositories/drizzle-suggestion.repository'
import { seedLike, seedRecord, seedUser } from './helpers/fixtures'
import { setupIntegrationSuite } from './helpers/suite'
import type { DrizzleService } from '@backend/database/drizzle.service'

setupIntegrationSuite('DrizzleSuggestionRepository (integration)', ({ db }) => {
  const drizzle = { db } as unknown as DrizzleService
  const repository = new DrizzleSuggestionRepository(drizzle)

  it('reads and upserts suggestion rules per genre', async () => {
    await db.insert(suggestionRules).values({ genre: 'ANIME', permission: false })

    expect((await repository.findRuleByGenre('ANIME'))?.permission).toBe(false)
    expect(await repository.findRuleByGenre('MOVIE')).toBeNull()

    const updated = await repository.upsertRule('ANIME', true)
    expect(updated).toEqual({ genre: 'ANIME', permission: true })
    const inserted = await repository.upsertRule('MOVIE', false)
    expect(inserted).toEqual({ genre: 'MOVIE', permission: false })
    expect(await repository.findAllRules()).toEqual(
      expect.arrayContaining([
        { genre: 'ANIME', permission: true },
        { genre: 'MOVIE', permission: false },
      ]),
    )
  })

  it('finds a configured limit or returns null', async () => {
    expect(await repository.findLimit('SUGGESTION')).toBeNull()

    await db.insert(limits).values({ name: 'SUGGESTION', quantity: 3 })

    expect((await repository.findLimit('SUGGESTION'))?.quantity).toBe(3)
  })

  it('counts only ownerships of the requested type', async () => {
    const user = await seedUser(db, 'suggester')
    const [suggestion] = await db
      .insert(records)
      .values(seedRecord({ type: 'SUGGESTION' }))
      .returning()
    const [written] = await db
      .insert(records)
      .values(seedRecord({ type: 'WRITTEN' }))
      .returning()
    if (!suggestion || !written) throw new Error('seed failed')
    await db.insert(suggestionOwnerships).values([
      { recordId: suggestion.id, userId: user.id },
      { recordId: written.id, userId: user.id },
    ])

    expect(await repository.countUserSuggestions(user.id, 'SUGGESTION')).toBe(1)
    expect(await repository.countUserSuggestions(user.id, 'WRITTEN')).toBe(1)
    expect(await repository.countUserSuggestions('other-user', 'SUGGESTION')).toBe(0)
  })

  it('creates a suggestion with ownership and loads it back with relations', async () => {
    const user = await seedUser(db, 'suggester')

    const created = await repository.createSuggestion(
      { title: 'Anime', posterUrl: '', genre: 'ANIME', link: 'https://shikimori.one/animes/1' },
      user.id,
    )

    expect(created.suggestionOwnership?.userId).toBe(user.id)
    const loaded = await repository.findSuggestions({ types: ['SUGGESTION'] })
    expect(loaded.map((record) => record.id)).toEqual([created.id])
  })

  it('filters suggestions by types and statuses', async () => {
    await db
      .insert(records)
      .values([
        seedRecord({ title: 'Suggestion Queue', type: 'SUGGESTION', status: 'QUEUE' }),
        seedRecord({ title: 'Suggestion Done', type: 'SUGGESTION', status: 'DONE' }),
        seedRecord({ title: 'Written Queue', type: 'WRITTEN', status: 'QUEUE' }),
        seedRecord({ title: 'Written Done', type: 'WRITTEN', status: 'DONE' }),
        seedRecord({ title: 'Order Queue', type: 'ORDER', status: 'QUEUE' }),
      ])

    const result = await repository.findSuggestions({
      types: ['SUGGESTION', 'WRITTEN'],
      statuses: ['QUEUE', 'PROGRESS'],
    })

    expect(result.map((record) => record.title).sort()).toEqual([
      'Suggestion Done',
      'Suggestion Queue',
      'Written Queue',
    ])
  })

  it('atomically rejects missing, foreign, and approved suggestions', async () => {
    const user = await seedUser(db, 'owner')
    const other = await seedUser(db, 'other')
    const approved = await repository.createSuggestion(
      { title: 'Approved', posterUrl: '', genre: 'ANIME', link: 'https://shikimori.one/animes/2' },
      user.id,
    )
    await db.update(records).set({ type: 'WRITTEN' }).where(eq(records.id, approved.id))

    expect(await repository.deleteOwnedSuggestion(999999, user.id)).toEqual({
      outcome: 'not_found',
    })
    expect(await repository.deleteOwnedSuggestion(approved.id, other.id)).toEqual({
      outcome: 'forbidden',
    })
    expect(await repository.deleteOwnedSuggestion(approved.id, user.id)).toEqual({
      outcome: 'not_suggestion',
    })
  })

  it('atomically deletes an owned suggestion with its likes, ownership and ratings', async () => {
    const user = await seedUser(db, 'owner')
    const liker = await seedUser(db, 'liker')
    const created = await repository.createSuggestion(
      { title: 'Anime', posterUrl: '', genre: 'ANIME', link: 'https://shikimori.one/animes/3' },
      user.id,
    )
    await seedLike(db, liker.id, created.id)
    // Оценка держит запись FK `restrict`: удаление без чистки recordRatings падало 500.
    await db.insert(recordRatings).values({
      id: crypto.randomUUID(),
      userId: liker.id,
      recordId: created.id,
      grade: 'LIKE',
    })

    expect(await repository.deleteOwnedSuggestion(created.id, user.id)).toEqual({
      outcome: 'deleted',
      genre: 'ANIME',
    })

    const recordRows = await db.select().from(records).where(eq(records.id, created.id))
    expect(recordRows).toHaveLength(0)
    const ratingRows = await db
      .select()
      .from(recordRatings)
      .where(eq(recordRatings.recordId, created.id))
    expect(ratingRows).toHaveLength(0)
  })
})

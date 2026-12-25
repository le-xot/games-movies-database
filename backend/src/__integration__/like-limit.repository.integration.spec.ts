import { expect, it } from 'bun:test'
import { likes, limits, records } from '@gmdb/database/schema'
import { and, eq } from 'drizzle-orm'
import { DrizzleLikeRepository } from '@backend/modules/like/repositories/drizzle-like.repository'
import { DrizzleLimitRepository } from '@backend/modules/limit/repositories/drizzle-limit.repository'
import { seedRecord, seedUser } from './helpers/fixtures'
import { setupIntegrationSuite } from './helpers/suite'
import type { DrizzleService } from '@backend/database/drizzle.service'

setupIntegrationSuite('DrizzleLikeRepository / DrizzleLimitRepository (integration)', ({ db }) => {
  const likeRepository = new DrizzleLikeRepository({ db } as unknown as DrizzleService)
  const limitRepository = new DrizzleLimitRepository({ db } as unknown as DrizzleService)

  it('creates a like and returns null on duplicate for the same user and record', async () => {
    const user = await seedUser(db, 'liker')
    const [record] = await db.insert(records).values(seedRecord()).returning()
    if (!record) throw new Error('seed failed')

    expect(await likeRepository.recordExists(record.id)).toBe(true)
    expect(await likeRepository.recordExists(record.id + 999_999)).toBe(false)

    const created = await likeRepository.create(user.id, record.id)

    expect(created).not.toBeNull()
    expect(created!.userId).toBe(user.id)
    expect(created!.recordId).toBe(record.id)
    expect(
      (
        await db.query.likes.findFirst({
          where: and(eq(likes.userId, user.id), eq(likes.recordId, record.id)),
        })
      )?.id,
    ).toBe(created!.id)
    expect(await likeRepository.create(user.id, record.id)).toBeNull()
  })

  it('deletes a like and reports the affected count', async () => {
    const user = await seedUser(db, 'liker')
    const [record] = await db.insert(records).values(seedRecord()).returning()
    if (!record) throw new Error('seed failed')
    await likeRepository.create(user.id, record.id)

    expect(await likeRepository.deleteByUserAndRecord(user.id, record.id)).toBe(1)
    expect(await likeRepository.deleteByUserAndRecord(user.id, record.id)).toBe(0)
    expect(
      await db.query.likes.findFirst({
        where: and(eq(likes.userId, user.id), eq(likes.recordId, record.id)),
      }),
    ).toBeUndefined()
  })

  it('updates an existing limit and lists limits via findAll', async () => {
    await db.insert(limits).values({ name: 'SUGGESTION', quantity: 5 })

    const updated = await limitRepository.upsert('SUGGESTION', 10)

    expect(updated.quantity).toBe(10)
    expect(await limitRepository.findAll()).toEqual([{ name: 'SUGGESTION', quantity: 10 }])
  })

  it('inserts a limit row when missing', async () => {
    const created = await limitRepository.upsert('SUGGESTION', 4)

    expect(created).toEqual({ name: 'SUGGESTION', quantity: 4 })
    expect(await limitRepository.findAll()).toEqual([{ name: 'SUGGESTION', quantity: 4 }])
  })

  it('creates only one like on concurrent duplicates and returns null for the second', async () => {
    const user = await seedUser(db, 'liker')
    const [record] = await db.insert(records).values(seedRecord()).returning()
    if (!record) throw new Error('seed failed')

    const results = await Promise.all([
      likeRepository.create(user.id, record.id),
      likeRepository.create(user.id, record.id),
    ])

    expect(results.filter((result) => result !== null)).toHaveLength(1)
    expect(results.filter((result) => result === null)).toHaveLength(1)
    expect(await db.select().from(likes)).toHaveLength(1)
  })
})

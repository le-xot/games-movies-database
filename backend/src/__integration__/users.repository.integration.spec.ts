import { expect, it } from 'bun:test'
import crypto from 'node:crypto'
import { RecordGrade, UserRole } from '@gmdb/contract'
import {
  cocktailBarItems,
  cocktailIngredients,
  likes,
  recordRatings,
  records,
  suggestionOwnerships,
  telegramNotificationChats,
  userAccounts,
  users,
  weatherNotificationSubscriptions,
  wordleGames,
  wordleNotificationSubscriptions,
} from '@gmdb/database/schema'
import { SQL } from 'bun'
import { eq, sql } from 'drizzle-orm'
import { DrizzleUserRepository } from '@backend/modules/user/repositories/drizzle-user.repository'
import { BadRequestError, ConflictError, ForbiddenError } from '@backend/utils/errors'
import { createTestDb, TEST_DATASOURCE_URL } from './helpers/db'
import { seedLike, seedRecord, seedUser } from './helpers/fixtures'
import { setupIntegrationSuite } from './helpers/suite'
import type { DrizzleService } from '@backend/database/drizzle.service'
import type { CreateUserData } from '@backend/modules/user/user.types'

function userData(overrides: Partial<CreateUserData> = {}): CreateUserData {
  return {
    login: 'user',
    role: UserRole.USER,
    profileImageUrl: '',
    color: '#333333',
    platform: 'TWITCH',
    platformUserId: crypto.randomUUID(),
    platformLogin: 'platform-user',
    ...overrides,
  }
}

setupIntegrationSuite('DrizzleUserRepository (integration)', ({ db }) => {
  const repository = new DrizzleUserRepository({ db } as unknown as DrizzleService)

  it('creates a user with its platform account and rejects a duplicate account', async () => {
    const platformUserId = crypto.randomUUID()

    const created = await repository.create(
      userData({ login: 'alice', platformUserId, platformLogin: 'alice-twitch' }),
    )

    expect(created.login).toBe('alice')
    const accounts = await repository.findAccountsByUserId(created.id)
    expect(accounts).toHaveLength(1)
    expect(accounts[0]?.platform).toBe('TWITCH')
    expect(accounts[0]?.platformLogin).toBe('alice-twitch')

    await expect(
      repository.create(userData({ login: 'bob', platformUserId: platformUserId })),
    ).rejects.toThrow()
  })

  it('finds by platform id and by case-insensitive trimmed login', async () => {
    const platformUserId = crypto.randomUUID()
    const created = await repository.create(userData({ login: 'Alice', platformUserId }))

    expect((await repository.findByPlatformId('TWITCH', platformUserId))?.id).toBe(created.id)
    expect(await repository.findByPlatformId('KICK', platformUserId)).toBeNull()
    expect((await repository.findByLogin('  alice  '))?.id).toBe(created.id)
    expect(await repository.findByLogin('unknown')).toBeNull()
  })

  it('finds Cyrillic login case-insensitively under C collation', async () => {
    const client = new SQL({ url: TEST_DATASOURCE_URL!, prepare: false })
    const isolatedDb = createTestDb(client)
    const rollback = new Error('rollback')
    try {
      await isolatedDb.transaction(async (tx) => {
        await tx.execute(sql`ALTER TABLE "users" ALTER COLUMN "login" TYPE text COLLATE "C"`)
        const txRepo = new DrizzleUserRepository({ db: tx } as unknown as DrizzleService)
        const created = await txRepo.create(userData({ login: 'Алексей' }))

        expect((await txRepo.findByLogin('алексей'))?.id).toBe(created.id)
        expect((await txRepo.findByLogin('  АЛЕКСЕЙ  '))?.id).toBe(created.id)

        throw rollback
      })
    } catch (error) {
      if (error !== rollback) throw error
    } finally {
      await client.close()
    }
  })

  it('updates fields and throws when the user is missing', async () => {
    const created = await repository.create(userData({ login: 'before' }))

    const updated = await repository.update(created.id, {
      login: 'after',
      role: UserRole.ADMIN,
    })

    expect(updated.login).toBe('after')
    expect(updated.role).toBe(UserRole.ADMIN)
    await expect(repository.update('missing-id', { login: 'x' })).rejects.toThrow('not found')
  })

  it('deletes the user and cascades child rows at the database level', async () => {
    const user = await seedUser(db, 'victim')
    const [record] = await db.insert(records).values(seedRecord()).returning()
    if (!record) throw new Error('seed failed')
    await db.insert(cocktailIngredients).values({
      id: 'victim-gin',
      name: 'Gin',
      category: 'SPIRIT',
      defaultTier: 'CORE',
      sortOrder: 0,
    })
    await seedLike(db, user.id, record.id)
    await db.insert(recordRatings).values({
      id: crypto.randomUUID(),
      userId: user.id,
      recordId: record.id,
      grade: RecordGrade.LIKE,
    })
    await db.insert(suggestionOwnerships).values({ recordId: record.id, userId: user.id })
    await db.insert(userAccounts).values({
      userId: user.id,
      platform: 'TWITCH',
      platformUserId: 'victim-tw',
      platformLogin: 'victim',
    })
    await db.insert(wordleGames).values({
      id: crypto.randomUUID(),
      userId: user.id,
      date: '2026-09-01',
      answer: 'слово',
    })
    await db.insert(cocktailBarItems).values({ userId: user.id, ingredientId: 'victim-gin' })

    await repository.deleteById(user.id)

    expect(await repository.findById(user.id)).toBeNull()
    expect(await db.select().from(likes).where(eq(likes.userId, user.id))).toHaveLength(0)
    expect(
      await db.select().from(recordRatings).where(eq(recordRatings.userId, user.id)),
    ).toHaveLength(0)
    expect(
      await db.select().from(suggestionOwnerships).where(eq(suggestionOwnerships.userId, user.id)),
    ).toHaveLength(0)
    expect(
      await db.select().from(userAccounts).where(eq(userAccounts.userId, user.id)),
    ).toHaveLength(0)
    expect(await db.select().from(wordleGames).where(eq(wordleGames.userId, user.id))).toHaveLength(
      0,
    )
    expect(
      await db.select().from(cocktailBarItems).where(eq(cocktailBarItems.userId, user.id)),
    ).toHaveLength(0)
  })

  it('throws ConflictError on case-insensitive duplicate logins and duplicate platform accounts', async () => {
    const first = await repository.create(
      userData({ login: 'Alice', platform: 'TWITCH', platformUserId: 'tw-dup-1' }),
    )
    const second = await repository.create(
      userData({ login: 'Bob', platform: 'KICK', platformUserId: 'kick-dup-1' }),
    )

    await expect(
      repository.create(
        userData({ login: 'alice', platform: 'GITHUB', platformUserId: 'gh-dup-1' }),
      ),
    ).rejects.toThrow(ConflictError)

    await expect(
      repository.create(
        userData({ login: 'Charlie', platform: 'TWITCH', platformUserId: 'tw-dup-1' }),
      ),
    ).rejects.toThrow(ConflictError)

    await expect(repository.update(second.id, { login: 'ALICE' })).rejects.toThrow(ConflictError)

    await expect(
      repository.linkPlatformAccount(second.id, {
        platform: 'TWITCH',
        platformUserId: 'tw-dup-1',
        platformLogin: 'alice',
      }),
    ).rejects.toThrow(ConflictError)

    await expect(
      repository.linkPlatformAccount(first.id, {
        platform: 'TWITCH',
        platformUserId: 'tw-other-1',
        platformLogin: 'alice2',
      }),
    ).rejects.toThrow(ConflictError)
  })

  it('links and unlinks platform accounts and prevents unlinking the last account', async () => {
    const user = await seedUser(db, 'linker')

    await repository.linkPlatformAccount(user.id, {
      platform: 'TWITCH',
      platformUserId: 'twitch-1',
      platformLogin: 'twitcher',
    })
    await repository.linkPlatformAccount(user.id, {
      platform: 'KICK',
      platformUserId: 'kick-1',
      platformLogin: 'kicker',
    })
    expect((await repository.findAccountsByUserId(user.id)).map((a) => a.platform)).toContain(
      'KICK',
    )

    expect(await repository.unlinkPlatformAccount(user.id, 'KICK')).toBe(true)
    expect((await repository.findAccountsByUserId(user.id)).map((a) => a.platform)).not.toContain(
      'KICK',
    )

    await expect(repository.unlinkPlatformAccount(user.id, 'TWITCH')).rejects.toThrow(
      'Cannot unlink the last account',
    )
  })

  it('merges users: moves non-conflicting rows, drops duplicates and elevates admin', async () => {
    const target = await seedUser(db, 'target')
    const source = await seedUser(db, 'source', UserRole.ADMIN)
    const [recordA] = await db
      .insert(records)
      .values(seedRecord({ title: 'A' }))
      .returning()
    const [recordB] = await db
      .insert(records)
      .values(seedRecord({ title: 'B' }))
      .returning()
    const [recordC] = await db
      .insert(records)
      .values(seedRecord({ title: 'C' }))
      .returning()
    if (!recordA || !recordB || !recordC) throw new Error('seed failed')

    await seedLike(db, target.id, recordA.id)
    await seedLike(db, source.id, recordA.id)
    await seedLike(db, source.id, recordB.id)
    await db.insert(recordRatings).values([
      { id: crypto.randomUUID(), userId: target.id, recordId: recordA.id, grade: RecordGrade.LIKE },
      {
        id: crypto.randomUUID(),
        userId: source.id,
        recordId: recordA.id,
        grade: RecordGrade.RECOMMEND,
      },
      { id: crypto.randomUUID(), userId: source.id, recordId: recordB.id, grade: RecordGrade.BEER },
    ])
    await db.insert(suggestionOwnerships).values({ recordId: recordC.id, userId: source.id })
    await db.insert(userAccounts).values([
      {
        userId: target.id,
        platform: 'TWITCH',
        platformUserId: 'tw-1',
        platformLogin: 'tw-target',
      },
      {
        userId: source.id,
        platform: 'TWITCH',
        platformUserId: 'tw-2',
        platformLogin: 'tw-source',
      },
      {
        userId: source.id,
        platform: 'KICK',
        platformUserId: 'kick-1',
        platformLogin: 'kick-source',
      },
    ])
    await db.insert(wordleGames).values([
      { id: crypto.randomUUID(), userId: target.id, date: '2026-09-01', answer: 'а' },
      { id: crypto.randomUUID(), userId: source.id, date: '2026-09-01', answer: 'б' },
      { id: crypto.randomUUID(), userId: source.id, date: '2026-09-02', answer: 'в' },
    ])

    const result = await repository.mergeUsers(target.id, source.id)

    expect(result).toEqual({
      accountsMoved: 1,
      accountsDropped: 1,
      likesMoved: 1,
      likesDropped: 1,
      ratingsMoved: 1,
      ratingsDropped: 1,
      suggestionsMoved: 1,
      wordleGamesMoved: 1,
      wordleGamesDropped: 1,
    })
    expect(await repository.findById(source.id)).toBeNull()
    const mergedTarget = await repository.findById(target.id)
    expect(mergedTarget?.role).toBe(UserRole.ADMIN)
    expect(mergedTarget?.tokenVersion).toBe(target.tokenVersion + 1)
    expect(
      (await repository.findAccountsByUserId(target.id)).map((a) => a.platform).sort(),
    ).toEqual(['KICK', 'TWITCH'])
    expect(await db.select().from(likes).where(eq(likes.userId, source.id))).toHaveLength(0)
    expect(
      await db.select().from(recordRatings).where(eq(recordRatings.userId, source.id)),
    ).toHaveLength(0)
    expect(
      (await db.select().from(recordRatings).where(eq(recordRatings.userId, target.id))).map(
        (rating) => [rating.recordId, rating.grade],
      ),
    ).toEqual([
      [recordA.id, RecordGrade.LIKE],
      [recordB.id, RecordGrade.BEER],
    ])
    expect(
      (
        await db
          .select()
          .from(suggestionOwnerships)
          .where(eq(suggestionOwnerships.recordId, recordC.id))
      )[0]?.userId,
    ).toBe(target.id)
    expect(
      await db.select().from(wordleGames).where(eq(wordleGames.userId, target.id)),
    ).toHaveLength(2)
  })

  it('merges cocktail bars of both users into the target', async () => {
    const target = await seedUser(db, 'bar-target')
    const source = await seedUser(db, 'bar-source')

    for (const id of ['gin', 'campari', 'vermouth']) {
      await db.insert(cocktailIngredients).values({
        id,
        name: id,
        category: 'SPIRIT',
        defaultTier: 'CORE',
        sortOrder: 0,
      })
    }
    await db.insert(cocktailBarItems).values([
      { userId: target.id, ingredientId: 'gin' },
      { userId: target.id, ingredientId: 'campari' },
      { userId: source.id, ingredientId: 'campari' },
      { userId: source.id, ingredientId: 'vermouth' },
    ])

    await repository.mergeUsers(target.id, source.id)

    expect(
      (await db.select().from(cocktailBarItems).where(eq(cocktailBarItems.userId, target.id)))
        .map((item) => item.ingredientId)
        .sort(),
    ).toEqual(['campari', 'gin', 'vermouth'])
    expect(
      await db.select().from(cocktailBarItems).where(eq(cocktailBarItems.userId, source.id)),
    ).toHaveLength(0)
  })

  it('rolls back the whole merge when a late step fails inside the transaction', async () => {
    const target = await seedUser(db, 'target')
    const source = await seedUser(db, 'source')
    const [record] = await db.insert(records).values(seedRecord()).returning()
    if (!record) throw new Error('seed failed')
    await seedLike(db, target.id, record.id)
    await seedLike(db, source.id, record.id)
    await db.insert(userAccounts).values([
      { userId: target.id, platform: 'TWITCH', platformUserId: 'tw-1', platformLogin: 't' },
      { userId: source.id, platform: 'KICK', platformUserId: 'k-1', platformLogin: 's' },
    ])
    await db.insert(wordleGames).values([
      { id: crypto.randomUUID(), userId: target.id, date: '2026-09-29', answer: 'а' },
      { id: crypto.randomUUID(), userId: source.id, date: '2026-09-29', answer: 'б' },
    ])

    const failingDb = {
      transaction: (callback: (tx: unknown) => Promise<unknown>) =>
        db.transaction((tx) =>
          callback(
            new Proxy(tx, {
              get(object, property, receiver) {
                if (property === 'delete') {
                  return (table: unknown) => {
                    if (table === wordleGames) throw new Error('boom')
                    return object.delete(table as never)
                  }
                }
                return Reflect.get(object, property, receiver)
              },
            }),
          ),
        ),
    }
    const failingRepository = new DrizzleUserRepository({
      db: failingDb,
    } as unknown as DrizzleService)

    await expect(failingRepository.mergeUsers(target.id, source.id)).rejects.toThrow('boom')

    expect(await db.select().from(userAccounts)).toHaveLength(2)
    expect(await db.select().from(likes)).toHaveLength(2)
    expect(await db.select().from(wordleGames)).toHaveLength(2)
    expect((await db.select().from(users)).map((user) => user.id).sort()).toEqual(
      [source.id, target.id].sort(),
    )
  })

  it('preserves moved rating updatedAt and does not cross-wire telegram subscriptions', async () => {
    const oldTimestamp = '2024-05-01T10:00:00.000Z'
    const [record] = await db
      .insert(records)
      .values(seedRecord({ title: 'Hist' }))
      .returning()
    if (!record) throw new Error('seed failed')

    // Case 1: target already has a chat -> source subscriptions must not move onto target's chat.
    const targetWithChat = await seedUser(db, 'tg-target-1')
    const sourceWithChat = await seedUser(db, 'tg-source-1')
    await db.insert(recordRatings).values({
      id: crypto.randomUUID(),
      userId: sourceWithChat.id,
      recordId: record.id,
      grade: RecordGrade.RECOMMEND,
      updatedAt: oldTimestamp,
    })
    await db.insert(telegramNotificationChats).values([
      { userId: targetWithChat.id, chatId: '101', telegramUsername: 't1' },
      { userId: sourceWithChat.id, chatId: '102', telegramUsername: 's1' },
    ])
    await db.insert(wordleNotificationSubscriptions).values({
      userId: sourceWithChat.id,
      morningEnabled: true,
      eveningEnabled: true,
    })
    await db.insert(weatherNotificationSubscriptions).values({
      userId: sourceWithChat.id,
      cityId: 1,
      cityName: 'Moscow',
      latitude: 55.75,
      longitude: 37.61,
      timezone: 'Europe/Moscow',
      sendTime: '09:00',
      enabled: true,
    })

    await repository.mergeUsers(targetWithChat.id, sourceWithChat.id)

    const [movedRating] = await db
      .select()
      .from(recordRatings)
      .where(eq(recordRatings.userId, targetWithChat.id))
    expect(movedRating?.updatedAt).toBe(oldTimestamp)
    expect(
      await db
        .select()
        .from(wordleNotificationSubscriptions)
        .where(eq(wordleNotificationSubscriptions.userId, targetWithChat.id)),
    ).toHaveLength(0)
    expect(
      await db
        .select()
        .from(weatherNotificationSubscriptions)
        .where(eq(weatherNotificationSubscriptions.userId, targetWithChat.id)),
    ).toHaveLength(0)

    // Case 2: target has no chat (dormant enabled sub) and source has a chat -> source state wins.
    const targetNoChat = await seedUser(db, 'tg-target-2')
    const sourceHasChat = await seedUser(db, 'tg-source-2')
    await db.insert(wordleNotificationSubscriptions).values({
      userId: targetNoChat.id,
      morningEnabled: true,
      eveningEnabled: true,
    })
    await db.insert(telegramNotificationChats).values({
      userId: sourceHasChat.id,
      chatId: '202',
      telegramUsername: 's2',
    })
    await db.insert(wordleNotificationSubscriptions).values({
      userId: sourceHasChat.id,
      morningEnabled: false,
      eveningEnabled: true,
    })

    await repository.mergeUsers(targetNoChat.id, sourceHasChat.id)

    const [movedChat] = await db
      .select()
      .from(telegramNotificationChats)
      .where(eq(telegramNotificationChats.userId, targetNoChat.id))
    expect(movedChat?.chatId).toBe('202')
    const [survivingSub] = await db
      .select()
      .from(wordleNotificationSubscriptions)
      .where(eq(wordleNotificationSubscriptions.userId, targetNoChat.id))
    expect(survivingSub?.morningEnabled).toBe(false)
    expect(survivingSub?.eveningEnabled).toBe(true)
  })

  it('findAllWithAccounts returns users with linked accounts ordered by account id', async () => {
    const user = await seedUser(db, 'with-accounts-1')
    await repository.linkPlatformAccount(user.id, {
      platform: 'KICK',
      platformUserId: 'kick-1',
      platformLogin: 'kick-login',
    })
    await repository.linkPlatformAccount(user.id, {
      platform: 'GITHUB',
      platformUserId: 'gh-1',
      platformLogin: 'gh-login',
    })

    const all = await repository.findAllWithAccounts()
    const found = all.find((entry) => entry.id === user.id)
    expect(found?.accounts.map((acc) => acc.platform)).toEqual(['KICK', 'GITHUB'])
  })

  it('rejects mergeUsers with forbidAdmin when either account is ADMIN without mutating data', async () => {
    const target = await seedUser(db, 'regular-user', UserRole.USER)
    const admin = await seedUser(db, 'admin-user', UserRole.ADMIN)
    const [record] = await db
      .insert(records)
      .values(seedRecord({ title: 'Guard' }))
      .returning()
    if (!record) throw new Error('seed failed')
    await seedLike(db, admin.id, record.id)

    await expect(repository.mergeUsers(target.id, admin.id, { forbidAdmin: true })).rejects.toThrow(
      ForbiddenError,
    )
    await expect(repository.mergeUsers(admin.id, target.id, { forbidAdmin: true })).rejects.toThrow(
      ForbiddenError,
    )

    expect(await repository.findById(target.id)).not.toBeNull()
    expect(await repository.findById(admin.id)).not.toBeNull()
    expect((await repository.findById(target.id))?.tokenVersion).toBe(target.tokenVersion)
    expect(await db.select().from(likes).where(eq(likes.userId, admin.id))).toHaveLength(1)
  })

  it('rejects mergeUsers when requiredAccountOwnership was unlinked before confirmation', async () => {
    const initiator = await seedUser(db, 'toctou-initiator')
    const other = await seedUser(db, 'toctou-other')
    await db.insert(userAccounts).values([
      {
        userId: initiator.id,
        platform: 'TELEGRAM',
        platformUserId: 'tg-init',
        platformLogin: 'init_tg',
      },
      {
        userId: other.id,
        platform: 'TWITCH',
        platformUserId: 'tw-other',
        platformLogin: 'other_tw',
      },
      {
        userId: other.id,
        platform: 'GITHUB',
        platformUserId: 'gh-other',
        platformLogin: 'other_gh',
      },
    ])

    await repository.unlinkPlatformAccount(other.id, 'GITHUB')

    await expect(
      repository.mergeUsers(initiator.id, other.id, {
        forbidAdmin: true,
        requiredAccountOwnership: {
          userId: other.id,
          platform: 'GITHUB',
          platformUserId: 'gh-other',
        },
      }),
    ).rejects.toThrow(ConflictError)

    expect(await repository.findById(initiator.id)).not.toBeNull()
    expect(await repository.findById(other.id)).not.toBeNull()
    expect((await repository.findById(initiator.id))?.tokenVersion).toBe(initiator.tokenVersion)
  })

  it('serializes concurrent unlinkPlatformAccount and mergeUsers without deadlock or TOCTOU bypass', async () => {
    const initiator = await seedUser(db, 'race-initiator')
    const other = await seedUser(db, 'race-other')
    await db.insert(userAccounts).values([
      {
        userId: initiator.id,
        platform: 'TELEGRAM',
        platformUserId: 'tg-race-init',
        platformLogin: 'race_init_tg',
      },
      {
        userId: other.id,
        platform: 'TWITCH',
        platformUserId: 'tw-race-other',
        platformLogin: 'race_other_tw',
      },
      {
        userId: other.id,
        platform: 'GITHUB',
        platformUserId: 'gh-race-other',
        platformLogin: 'race_other_gh',
      },
    ])

    const [unlinkOutcome, mergeOutcome] = await Promise.allSettled([
      repository.unlinkPlatformAccount(other.id, 'GITHUB'),
      repository.mergeUsers(initiator.id, other.id, {
        forbidAdmin: true,
        requiredAccountOwnership: {
          userId: other.id,
          platform: 'GITHUB',
          platformUserId: 'gh-race-other',
        },
      }),
    ])

    if (mergeOutcome.status === 'fulfilled') {
      expect(await repository.findById(other.id)).toBeNull()
      expect(unlinkOutcome.status).toBe('rejected')
      if (unlinkOutcome.status === 'rejected') {
        expect(unlinkOutcome.reason).toBeInstanceOf(BadRequestError)
      }
    } else {
      expect(mergeOutcome.reason).toBeInstanceOf(ConflictError)
      expect(unlinkOutcome.status).toBe('fulfilled')
      expect(await repository.findById(initiator.id)).not.toBeNull()
      expect(await repository.findById(other.id)).not.toBeNull()
    }
  })

  it('getMergePreview computes accurate counts and overlap conflicts for both accounts', async () => {
    const current = await seedUser(db, 'preview-current')
    const other = await seedUser(db, 'preview-other')
    const [recordA, recordB] = await db
      .insert(records)
      .values([seedRecord({ title: 'Overlap' }), seedRecord({ title: 'Unique' })])
      .returning()
    if (!recordA || !recordB) throw new Error('seed failed')

    await db.insert(userAccounts).values([
      { userId: current.id, platform: 'TWITCH', platformUserId: 'p-tw-1', platformLogin: 'cur_tw' },
      {
        userId: current.id,
        platform: 'TELEGRAM',
        platformUserId: 'p-tg-1',
        platformLogin: 'cur_tg',
      },
      { userId: other.id, platform: 'TWITCH', platformUserId: 'p-tw-2', platformLogin: 'oth_tw' },
      { userId: other.id, platform: 'GITHUB', platformUserId: 'p-gh-1', platformLogin: 'oth_gh' },
    ])
    await seedLike(db, current.id, recordA.id)
    await seedLike(db, other.id, recordA.id)
    await seedLike(db, other.id, recordB.id)
    await db.insert(recordRatings).values([
      {
        id: crypto.randomUUID(),
        userId: current.id,
        recordId: recordA.id,
        grade: RecordGrade.LIKE,
      },
      {
        id: crypto.randomUUID(),
        userId: other.id,
        recordId: recordA.id,
        grade: RecordGrade.RECOMMEND,
      },
      {
        id: crypto.randomUUID(),
        userId: other.id,
        recordId: recordB.id,
        grade: RecordGrade.BEER,
      },
    ])
    await db.insert(suggestionOwnerships).values({ recordId: recordB.id, userId: current.id })
    await db.insert(wordleGames).values([
      { id: crypto.randomUUID(), userId: current.id, date: '2026-10-01', answer: 'а' },
      { id: crypto.randomUUID(), userId: other.id, date: '2026-10-01', answer: 'б' },
      { id: crypto.randomUUID(), userId: other.id, date: '2026-10-02', answer: 'в' },
    ])
    await db.insert(cocktailIngredients).values({
      id: 'preview-gin',
      name: 'Gin',
      category: 'SPIRIT',
      defaultTier: 'CORE',
      sortOrder: 0,
    })
    await db.insert(cocktailBarItems).values({ userId: current.id, ingredientId: 'preview-gin' })
    await db.insert(telegramNotificationChats).values([
      { userId: current.id, chatId: '301', telegramUsername: 'cur_tg' },
      { userId: other.id, chatId: '302', telegramUsername: 'oth_tg' },
    ])

    const preview = await repository.getMergePreview(current.id, other.id)

    expect(preview).not.toBeNull()
    expect(preview?.current.accounts).toEqual([
      { platform: 'TWITCH', platformLogin: 'cur_tw' },
      { platform: 'TELEGRAM', platformLogin: 'cur_tg' },
    ])
    expect(preview?.other.accounts).toEqual([
      { platform: 'TWITCH', platformLogin: 'oth_tw' },
      { platform: 'GITHUB', platformLogin: 'oth_gh' },
    ])
    expect(preview?.current.stats).toEqual({
      ratingsCount: 1,
      likesCount: 1,
      suggestionsCount: 1,
      wordleGamesCount: 1,
      cocktailBarCount: 1,
      hasTelegramNotifications: true,
      unlockedFramesCount: 0,
    })
    expect(preview?.other.stats).toEqual({
      ratingsCount: 2,
      likesCount: 2,
      suggestionsCount: 0,
      wordleGamesCount: 2,
      cocktailBarCount: 0,
      hasTelegramNotifications: true,
      unlockedFramesCount: 0,
    })
    expect(preview?.conflicts).toEqual({
      platforms: ['TWITCH'],
      overlappingRatings: 1,
      overlappingLikes: 1,
      overlappingWordleGames: 1,
      bothHaveTelegramNotifications: true,
    })
  })
})

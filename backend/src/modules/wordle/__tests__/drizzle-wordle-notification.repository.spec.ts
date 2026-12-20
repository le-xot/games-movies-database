import { describe, expect, it, mock } from 'bun:test'
import { DrizzleWordleNotificationRepository } from '@backend/modules/wordle/repositories/drizzle-wordle-notification.repository'

const ROW = {
  id: 1,
  userId: 'user-1',
  morningEnabled: false,
  eveningEnabled: true,
  morningTime: '10:30',
  eveningTime: '21:15',
  createdAt: '2026-09-20T09:00:00Z',
}

describe('DrizzleWordleNotificationRepository', () => {
  it('returns existing subscription on upsert without inserting', async () => {
    const insert = mock(() => ({}))
    const db = {
      query: {
        wordleNotificationSubscriptions: {
          findFirst: mock(() => Promise.resolve(ROW)),
        },
      },
      insert,
    }
    const repository = new DrizzleWordleNotificationRepository({ db } as never)

    const result = await repository.upsert('user-1')

    expect(result).toEqual(ROW)
    expect(insert).not.toHaveBeenCalled()
  })

  it('inserts a subscription when the user has none', async () => {
    const inserts: unknown[] = []
    const db = {
      query: {
        wordleNotificationSubscriptions: {
          findFirst: mock(() => Promise.resolve(undefined)),
        },
      },
      insert: mock(() => ({
        values: mock((values: unknown) => {
          inserts.push(values)
          return {
            onConflictDoNothing: mock(() => ({
              returning: mock(() => Promise.resolve([ROW])),
            })),
          }
        }),
      })),
    }
    const repository = new DrizzleWordleNotificationRepository({ db } as never)

    const result = await repository.upsert('user-1')

    expect(result).toEqual(ROW)
    expect(inserts[0]).toEqual({ userId: 'user-1' })
  })

  it('creates subscription on updateSettings when missing', async () => {
    const inserts: unknown[] = []
    const db = {
      query: {
        wordleNotificationSubscriptions: {
          findFirst: mock(() => Promise.resolve(undefined)),
        },
      },
      insert: mock(() => ({
        values: mock((values: unknown) => {
          inserts.push(values)
          return {
            onConflictDoUpdate: mock(() => ({
              returning: mock(() => Promise.resolve([ROW])),
            })),
          }
        }),
      })),
    }
    const repository = new DrizzleWordleNotificationRepository({ db } as never)

    const result = await repository.updateSettings('user-1', {
      morningEnabled: true,
      morningTime: '09:00',
    })

    expect(result).toEqual(ROW)
    expect(inserts[0]).toEqual({
      userId: 'user-1',
      morningEnabled: true,
      eveningEnabled: false,
      morningTime: '09:00',
      eveningTime: null,
    })
  })

  it('collects yesterday winners as user ids', async () => {
    const where = mock(() => Promise.resolve([{ userId: 'user-1' }, { userId: 'user-2' }]))
    const db = {
      selectDistinct: mock(() => ({ from: mock(() => ({ where })) })),
    }
    const repository = new DrizzleWordleNotificationRepository({ db } as never)

    expect(await repository.findUserIdsWonOnDate('2026-09-19')).toEqual(['user-1', 'user-2'])
  })
})

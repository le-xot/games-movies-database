import { beforeEach, describe, expect, it, mock } from 'bun:test'
import { AccountPlatform, UserRole } from '@gmdb/contract'
import {
  ACCOUNT_MERGE_KEY_PREFIX,
  ACCOUNT_MERGE_TTL_SECONDS,
  AccountMergeService,
} from '@backend/modules/auth/account-merge.service'
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
} from '@backend/utils/errors'
import type { AuthService } from '@backend/modules/auth/auth.service'
import type { UserService } from '@backend/modules/user/user.service'
import type { MergePreviewData, UserDomain } from '@backend/modules/user/user.types'
import type { RedisSender } from '@backend/utils/redis'

function makeUser(overrides: Partial<UserDomain> = {}): UserDomain {
  return {
    id: 'user-a',
    login: 'alice',
    role: UserRole.USER,
    profileImageUrl: '/api/avatar/user-a',
    color: '#333333',
    hasCustomAvatar: false,
    avatarFrameId: null,
    unlockedAvatarFrameIds: [],
    tokenVersion: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function makePreview(overrides: Partial<MergePreviewData> = {}): MergePreviewData {
  return {
    currentRole: UserRole.USER,
    otherRole: UserRole.USER,
    current: {
      id: 'user-a',
      login: 'alice',
      profileImageUrl: '/api/avatar/user-a',
      avatarFrameId: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      accounts: [{ platform: AccountPlatform.TELEGRAM, platformLogin: 'alice_tg' }],
      stats: {
        ratingsCount: 3,
        likesCount: 2,
        suggestionsCount: 1,
        wordleGamesCount: 5,
        cocktailBarCount: 4,
        hasTelegramNotifications: true,
        unlockedFramesCount: 1,
      },
    },
    other: {
      id: 'user-b',
      login: 'alice_gh',
      profileImageUrl: '/api/avatar/user-b',
      avatarFrameId: null,
      createdAt: '2026-02-01T00:00:00.000Z',
      accounts: [{ platform: AccountPlatform.GITHUB, platformLogin: 'alice-dev' }],
      stats: {
        ratingsCount: 1,
        likesCount: 0,
        suggestionsCount: 0,
        wordleGamesCount: 2,
        cocktailBarCount: 1,
        hasTelegramNotifications: false,
        unlockedFramesCount: 0,
      },
    },
    conflicts: {
      platforms: [],
      overlappingRatings: 0,
      overlappingLikes: 0,
      overlappingWordleGames: 0,
      bothHaveTelegramNotifications: false,
    },
    ...overrides,
  }
}

function createMemoryRedis() {
  const store = new Map<string, string>()
  const commands: Array<{ command: string; args: string[] }> = []

  const redis: RedisSender = {
    send: mock(async (command: string, args: string[]) => {
      commands.push({ command, args })
      if (command === 'SET') {
        const [key, value] = args
        if (key && value !== undefined) store.set(key, value)
        return 'OK'
      }
      if (command === 'GET') {
        return store.get(args[0] ?? '') ?? null
      }
      if (command === 'GETDEL') {
        const key = args[0] ?? ''
        const val = store.get(key) ?? null
        store.delete(key)
        return val
      }
      if (command === 'DEL') {
        const existed = store.delete(args[0] ?? '')
        return existed ? 1 : 0
      }
      return null
    }),
  }

  return { redis, store, commands }
}

describe('AccountMergeService', () => {
  let userService: {
    getUserById: ReturnType<typeof mock>
    getUserByPlatformId: ReturnType<typeof mock>
    getMergePreview: ReturnType<typeof mock>
    mergeUsers: ReturnType<typeof mock>
  }
  let authService: {
    issueSessionToken: ReturnType<typeof mock>
  }
  let memory: ReturnType<typeof createMemoryRedis>
  let service: AccountMergeService

  const userA = makeUser({ id: 'user-a', login: 'alice' })
  const userB = makeUser({ id: 'user-b', login: 'alice_gh' })

  beforeEach(() => {
    memory = createMemoryRedis()
    userService = {
      getUserById: mock(async (id: string) => {
        if (id === 'user-a') return userA
        if (id === 'user-b') return userB
        return null
      }),
      getUserByPlatformId: mock(async () => userB),
      getMergePreview: mock(async () => makePreview()),
      mergeUsers: mock(async () => ({
        accountsMoved: 1,
        accountsDropped: 0,
        likesMoved: 0,
        likesDropped: 0,
        ratingsMoved: 1,
        ratingsDropped: 0,
        suggestionsMoved: 0,
        wordleGamesMoved: 2,
        wordleGamesDropped: 0,
      })),
    }
    authService = {
      issueSessionToken: mock(async (userId: string) => `jwt-for-${userId}`),
    }
    service = new AccountMergeService(
      userService as unknown as UserService,
      authService as unknown as AuthService,
      memory.redis,
    )
  })

  describe('createPendingMerge', () => {
    it('stores a one-time merge ticket in Redis with TTL and removes the previous token', async () => {
      const prevKey = `${ACCOUNT_MERGE_KEY_PREFIX}:user-a:old-token`
      memory.store.set(prevKey, 'stale')

      const token = await service.createPendingMerge(
        'user-a',
        'user-b',
        AccountPlatform.GITHUB,
        'gh-101',
        'old-token',
      )

      expect(token.length).toBeGreaterThan(20)
      expect(memory.store.has(prevKey)).toBe(false)
      const storedKey = `${ACCOUNT_MERGE_KEY_PREFIX}:user-a:${token}`
      const stored = JSON.parse(memory.store.get(storedKey) ?? '{}')
      expect(stored).toMatchObject({
        initiatorUserId: 'user-a',
        otherUserId: 'user-b',
        triggerPlatform: AccountPlatform.GITHUB,
        triggerPlatformUserId: 'gh-101',
      })
      expect(memory.commands).toContainEqual({
        command: 'SET',
        args: [storedKey, expect.any(String), 'EX', String(ACCOUNT_MERGE_TTL_SECONDS)],
      })
    })

    it('rejects merging a user with themselves', async () => {
      await expect(
        service.createPendingMerge('user-a', 'user-a', AccountPlatform.GITHUB, 'gh-101'),
      ).rejects.toThrow(BadRequestError)
    })

    it('rejects when either user is an admin', async () => {
      userService.getUserById = mock(async (id: string) =>
        id === 'user-a' ? makeUser({ id: 'user-a', role: UserRole.ADMIN }) : userB,
      )

      await expect(
        service.createPendingMerge('user-a', 'user-b', AccountPlatform.GITHUB, 'gh-101'),
      ).rejects.toThrow(ForbiddenError)
      expect(memory.store.size).toBe(0)
    })

    it('throws NotFoundError when one of the users is missing', async () => {
      await expect(
        service.createPendingMerge('user-a', 'missing', AccountPlatform.GITHUB, 'gh-101'),
      ).rejects.toThrow(NotFoundError)
    })

    it('fails closed with ServiceUnavailableError when Redis fails', async () => {
      const brokenRedis: RedisSender = {
        send: mock(() => Promise.reject(new Error('redis down'))),
      }
      const brokenService = new AccountMergeService(
        userService as unknown as UserService,
        authService as unknown as AuthService,
        brokenRedis,
      )

      await expect(
        brokenService.createPendingMerge('user-a', 'user-b', AccountPlatform.GITHUB, 'gh-101'),
      ).rejects.toThrow(ServiceUnavailableError)
    })
  })

  describe('getPendingMerge', () => {
    it('returns preview without consuming the ticket', async () => {
      const token = await service.createPendingMerge(
        'user-a',
        'user-b',
        AccountPlatform.GITHUB,
        'gh-101',
      )

      const first = await service.getPendingMerge('user-a', token)
      const second = await service.getPendingMerge('user-a', token)

      expect(first?.current.id).toBe('user-a')
      expect(first?.other.id).toBe('user-b')
      expect(first?.triggerPlatform).toBe(AccountPlatform.GITHUB)
      expect(second).toEqual(first)
    })

    it('isolates tickets per initiator userId', async () => {
      const token = await service.createPendingMerge(
        'user-a',
        'user-b',
        AccountPlatform.GITHUB,
        'gh-101',
      )

      expect(await service.getPendingMerge('user-b', token)).toBeNull()
    })

    it('invalidates the ticket when one of the users becomes an admin', async () => {
      const token = await service.createPendingMerge(
        'user-a',
        'user-b',
        AccountPlatform.GITHUB,
        'gh-101',
      )
      userService.getMergePreview = mock(async () => makePreview({ otherRole: UserRole.ADMIN }))

      expect(await service.getPendingMerge('user-a', token)).toBeNull()
      expect(memory.store.size).toBe(0)
    })

    it('invalidates the ticket if the conflicting OAuth provider was unlinked from otherUser', async () => {
      const token = await service.createPendingMerge(
        'user-a',
        'user-b',
        AccountPlatform.GITHUB,
        'gh-101',
      )
      userService.getUserByPlatformId = mock(async () => null)

      expect(await service.getPendingMerge('user-a', token)).toBeNull()
      expect(memory.store.size).toBe(0)
    })
  })

  describe('confirmPendingMerge', () => {
    it('consumes the ticket atomically, merges with forbidAdmin and ownership check, and issues a fresh session token for current user', async () => {
      const token = await service.createPendingMerge(
        'user-a',
        'user-b',
        AccountPlatform.GITHUB,
        'gh-101',
      )

      const confirmed = await service.confirmPendingMerge('user-a', token, 'user-a')

      expect(userService.mergeUsers).toHaveBeenCalledWith('user-a', 'user-b', {
        forbidAdmin: true,
        requiredAccountOwnership: {
          userId: 'user-b',
          platform: AccountPlatform.GITHUB,
          platformUserId: 'gh-101',
        },
      })
      expect(authService.issueSessionToken).toHaveBeenCalledWith('user-a')
      expect(confirmed.user.id).toBe('user-a')
      expect(confirmed.sessionToken).toBe('jwt-for-user-a')

      await expect(service.confirmPendingMerge('user-a', token, 'user-a')).rejects.toThrow(
        BadRequestError,
      )
    })

    it('supports keeping the other account and switches session to it', async () => {
      const token = await service.createPendingMerge(
        'user-a',
        'user-b',
        AccountPlatform.GITHUB,
        'gh-101',
      )

      const confirmed = await service.confirmPendingMerge('user-a', token, 'user-b')

      expect(userService.mergeUsers).toHaveBeenCalledWith('user-b', 'user-a', {
        forbidAdmin: true,
        requiredAccountOwnership: {
          userId: 'user-b',
          platform: AccountPlatform.GITHUB,
          platformUserId: 'gh-101',
        },
      })
      expect(authService.issueSessionToken).toHaveBeenCalledWith('user-b')
      expect(confirmed.user.id).toBe('user-b')
      expect(confirmed.sessionToken).toBe('jwt-for-user-b')
    })

    it('rejects a targetUserId outside the two accounts in the ticket', async () => {
      const token = await service.createPendingMerge(
        'user-a',
        'user-b',
        AccountPlatform.GITHUB,
        'gh-101',
      )

      await expect(service.confirmPendingMerge('user-a', token, 'user-c')).rejects.toThrow(
        BadRequestError,
      )
      expect(userService.mergeUsers).not.toHaveBeenCalled()
    })

    it('rejects an expired or missing ticket', async () => {
      await expect(service.confirmPendingMerge('user-a', 'unknown', 'user-a')).rejects.toThrow(
        BadRequestError,
      )
    })
  })

  describe('cancelPendingMerge', () => {
    it('deletes the ticket from Redis', async () => {
      const token = await service.createPendingMerge(
        'user-a',
        'user-b',
        AccountPlatform.GITHUB,
        'gh-101',
      )
      expect(memory.store.size).toBe(1)

      await service.cancelPendingMerge('user-a', token)

      expect(memory.store.size).toBe(0)
    })
  })
})

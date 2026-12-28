import { beforeEach, describe, expect, it, mock } from 'bun:test'
import { AccountPlatform, UserRole } from '@gmdb/contract'
import { createMock } from '@backend/__tests__/helpers/mock-factory'
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '@backend/utils/errors'
import { DrizzleUserRepository } from '../repositories/drizzle-user.repository'
import { UserService } from '../user.service'
import type { UserDomain } from '../user.types'

describe('UserService', () => {
  let service: UserService
  let mockRepo: DrizzleUserRepository
  let mockEventEmitter: { emit: ReturnType<typeof mock> }
  let mockAvatarService: {
    generateAndStoreDefaultAvatar: ReturnType<typeof mock>
    deleteUserAvatars: ReturnType<typeof mock>
  }
  let mockStats: { countRatings: ReturnType<typeof mock>; maxWordleStreak: ReturnType<typeof mock> }

  beforeEach(() => {
    mockRepo = createMock(DrizzleUserRepository)
    mockRepo.findByLogin = mock(() => Promise.resolve(null))
    mockEventEmitter = { emit: mock(() => {}) }
    mockAvatarService = {
      generateAndStoreDefaultAvatar: mock(() => Promise.resolve('/api/avatar/user-1?t=1')),
      deleteUserAvatars: mock(() => Promise.resolve()),
    }
    mockStats = {
      countRatings: mock(() => Promise.resolve(0)),
      maxWordleStreak: mock(() => Promise.resolve(0)),
    }
    service = new UserService(
      mockRepo,
      mockEventEmitter as any,
      mockAvatarService as any,
      mockStats as any,
    )
  })

  describe('upsertUser', () => {
    const baseUser: UserDomain = {
      id: 'user-1',
      login: 'old-login',
      role: UserRole.USER,
      profileImageUrl: '/api/avatar/user-1?t=old',
      color: '#111111',
      hasCustomAvatar: false,
      avatarFrameId: null,
      unlockedAvatarFrameIds: [],
      tokenVersion: 0,
      createdAt: '2024-01-01',
    }

    it('preserves existing default avatar on login without overwriting custom nickname initial', async () => {
      const updatedUser: UserDomain = {
        ...baseUser,
        role: UserRole.ADMIN,
        color: '#222222',
      }
      mockRepo.findByPlatformId = mock(() => Promise.resolve(baseUser)) as any
      const update = mock(() => Promise.resolve(updatedUser)) as any
      mockRepo.update = update

      const result = await service.upsertUser(
        'user-1',
        {
          login: 'new-login',
          role: UserRole.ADMIN,
          platformAvatar: 'https://cdn.example.com/avatar.jpg',
          color: '#222222',
        },
        'TWITCH',
      )

      expect(result).toEqual(updatedUser)
      expect(mockAvatarService.generateAndStoreDefaultAvatar).not.toHaveBeenCalled()
      expect(update).toHaveBeenCalledWith('user-1', {
        role: UserRole.ADMIN,
        color: '#222222',
      })
    })

    it('generates default avatar using site login when profileImageUrl is empty', async () => {
      const emptyAvatarUser: UserDomain = { ...baseUser, profileImageUrl: '' }
      const updatedUser: UserDomain = {
        ...emptyAvatarUser,
        profileImageUrl: '/api/avatar/user-1?t=1',
      }
      mockRepo.findByPlatformId = mock(() => Promise.resolve(emptyAvatarUser)) as any
      const update = mock(() => Promise.resolve(updatedUser)) as any
      mockRepo.update = update

      const result = await service.upsertUser('user-1', { login: 'oauth-login' }, 'TWITCH')

      expect(result).toEqual(updatedUser)
      expect(mockAvatarService.generateAndStoreDefaultAvatar).toHaveBeenCalledWith(
        'user-1',
        'old-login',
      )
      expect(update).toHaveBeenCalledWith('user-1', {
        role: undefined,
        profileImageUrl: '/api/avatar/user-1?t=1',
        color: undefined,
      })
    })

    it('skips avatar generation, DB update and UPDATE_USERS emit when nothing changed on login', async () => {
      const customUser: UserDomain = { ...baseUser, hasCustomAvatar: true }
      mockRepo.findByPlatformId = mock(() => Promise.resolve(customUser)) as any
      const update = mock(() => Promise.resolve(customUser)) as any
      mockRepo.update = update

      const result = await service.upsertUser('user-1', { login: 'new-login' }, 'TWITCH')

      expect(result).toEqual(customUser)
      expect(mockAvatarService.generateAndStoreDefaultAvatar).not.toHaveBeenCalled()
      expect(update).not.toHaveBeenCalled()
      expect(mockEventEmitter.emit).not.toHaveBeenCalled()
    })

    it('disambiguates colliding login on first OAuth signup while preserving platformLogin', async () => {
      const createdUser: UserDomain = {
        ...baseUser,
        id: 'user-3',
        login: 'taken_kick',
        profileImageUrl: '',
      }
      mockRepo.findByPlatformId = mock(() => Promise.resolve(null)) as any
      mockRepo.findByLogin = mock((login: string) =>
        Promise.resolve(login === 'taken' ? baseUser : null),
      ) as any
      const create = mock(() => Promise.resolve(createdUser)) as any
      mockRepo.create = create
      mockRepo.update = mock(() =>
        Promise.resolve({ ...createdUser, profileImageUrl: '/api/avatar/user-3?t=1' }),
      ) as any

      await service.upsertUser('kick-9', { login: 'taken' }, 'KICK')

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          login: 'taken_kick',
          platformLogin: 'taken',
        }),
      )
    })

    it('returns the concurrently created user when create throws ConflictError for the same platform', async () => {
      const racedUser: UserDomain = {
        ...baseUser,
        id: 'user-raced',
        login: 'racer',
      }
      let calls = 0
      mockRepo.findByPlatformId = mock(() => {
        calls += 1
        return Promise.resolve(calls === 1 ? null : racedUser)
      }) as any
      mockRepo.create = mock(() => Promise.reject(new ConflictError('duplicate'))) as any

      const result = await service.upsertUser('kick-race', { login: 'racer' }, 'KICK')

      expect(result).toEqual(racedUser)
      expect(mockRepo.update).not.toHaveBeenCalled()
      expect(mockEventEmitter.emit).not.toHaveBeenCalled()
    })

    it('falls back to the next login candidate when create hits a concurrent login collision', async () => {
      const createdUser: UserDomain = {
        ...baseUser,
        id: 'user-4',
        login: 'race_kick',
        profileImageUrl: '',
      }
      mockRepo.findByPlatformId = mock(() => Promise.resolve(null)) as any
      let createAttempt = 0
      const create = mock((input: { login: string }) => {
        createAttempt += 1
        if (createAttempt === 1) {
          return Promise.reject(new ConflictError('Логин уже занят'))
        }
        return Promise.resolve({ ...createdUser, login: input.login })
      }) as any
      mockRepo.create = create
      mockRepo.update = mock((id: string, data: { profileImageUrl: string }) =>
        Promise.resolve({ ...createdUser, id, profileImageUrl: data.profileImageUrl }),
      ) as any

      const result = await service.upsertUser('kick-10', { login: 'race' }, 'KICK')

      expect(create).toHaveBeenCalledTimes(2)
      expect((create as ReturnType<typeof mock>).mock.calls[0]?.[0]).toMatchObject({
        login: 'race',
      })
      expect((create as ReturnType<typeof mock>).mock.calls[1]?.[0]).toMatchObject({
        login: 'race_kick',
      })
      expect(result.login).toBe('race_kick')
    })

    it('keeps empty url when generation fails on login', async () => {
      const emptyAvatarUser: UserDomain = { ...baseUser, profileImageUrl: '' }
      const updatedUser: UserDomain = { ...emptyAvatarUser }
      mockRepo.findByPlatformId = mock(() => Promise.resolve(emptyAvatarUser)) as any
      const update = mock(() => Promise.resolve(updatedUser)) as any
      mockRepo.update = update
      mockAvatarService.generateAndStoreDefaultAvatar = mock(() =>
        Promise.reject(new Error('s3 down')),
      )

      const result = await service.upsertUser('user-1', { login: 'new-login' }, 'TWITCH')

      expect(result).toEqual(updatedUser)
      expect(update).toHaveBeenCalledWith('user-1', {
        role: undefined,
        profileImageUrl: '',
        color: undefined,
      })
      expect(mockEventEmitter.emit).toHaveBeenCalledWith('update-users', {
        userId: 'user-1',
        action: 'updated',
      })
    })

    it('creates a user with a generated avatar and no oauth profile photo', async () => {
      const createdUser: UserDomain = {
        id: 'user-2',
        login: 'new-user',
        role: UserRole.USER,
        profileImageUrl: '',
        color: '#333333',
        hasCustomAvatar: false,
        avatarFrameId: null,
        unlockedAvatarFrameIds: [],
        tokenVersion: 0,
        createdAt: '2024-01-02',
      }
      const updatedUser: UserDomain = {
        ...createdUser,
        profileImageUrl: '/api/avatar/user-2?t=1',
      }
      mockRepo.findByPlatformId = mock(() => Promise.resolve(null)) as any
      const create = mock(() => Promise.resolve(createdUser)) as any
      mockRepo.create = create
      const update = mock(() => Promise.resolve(updatedUser)) as any
      mockRepo.update = update
      mockAvatarService.generateAndStoreDefaultAvatar = mock(() =>
        Promise.resolve('/api/avatar/user-2?t=1'),
      )

      const result = await service.upsertUser(
        'twitch-platform-777',
        {
          login: 'new-user',
          platformAvatar: 'https://cdn.example.com/avatar.jpg',
        },
        'TWITCH',
      )

      expect(create).toHaveBeenCalledWith({
        login: 'new-user',
        role: UserRole.USER,
        profileImageUrl: '',
        color: '#333333',
        platform: 'TWITCH',
        platformUserId: 'twitch-platform-777',
        platformLogin: 'new-user',
        platformAvatar: 'https://cdn.example.com/avatar.jpg',
      })
      expect(mockAvatarService.generateAndStoreDefaultAvatar).toHaveBeenCalledWith(
        'user-2',
        'new-user',
      )
      expect(update).toHaveBeenCalledWith('user-2', {
        profileImageUrl: '/api/avatar/user-2?t=1',
      })
      expect(result.profileImageUrl).toBe('/api/avatar/user-2?t=1')
    })
  })

  describe('getUserById', () => {
    it('delegates to repository.findById', async () => {
      const user: UserDomain = {
        id: 'user-5',
        login: 'login-5',
        role: UserRole.ADMIN,
        profileImageUrl: 'url',
        color: '#555555',
        hasCustomAvatar: false,
        avatarFrameId: null,
        unlockedAvatarFrameIds: [],
        tokenVersion: 0,
        createdAt: '2024-01-06',
      }
      const findById = mock(() =>
        Promise.resolve(user),
      ) as unknown as DrizzleUserRepository['findById']
      mockRepo.findById = findById

      const result = await service.getUserById('user-5')

      expect(result).toEqual(user)
      expect(findById).toHaveBeenCalledWith('user-5')
    })
  })

  describe('getAllUsersWithAccounts / getAdminUser', () => {
    it('delegates getAllUsersWithAccounts to repository.findAllWithAccounts', async () => {
      const users = [
        {
          id: 'user-6',
          login: 'login-6',
          role: UserRole.USER,
          profileImageUrl: 'url',
          color: '#666666',
          hasCustomAvatar: false,
          avatarFrameId: null,
          unlockedAvatarFrameIds: [],
          tokenVersion: 0,
          createdAt: '2024-01-07',
          accounts: [],
        },
      ]
      const findAllWithAccounts = mock(() =>
        Promise.resolve(users),
      ) as unknown as DrizzleUserRepository['findAllWithAccounts']
      mockRepo.findAllWithAccounts = findAllWithAccounts

      const result = await service.getAllUsersWithAccounts()

      expect(result).toEqual(users)
      expect(findAllWithAccounts).toHaveBeenCalledTimes(1)
    })

    it('delegates getAdminUser to repository.findAdmin', async () => {
      const admin: UserDomain = {
        id: 'admin-1',
        login: 'admin',
        role: UserRole.ADMIN,
        profileImageUrl: 'url',
        color: '#000000',
        hasCustomAvatar: false,
        avatarFrameId: null,
        unlockedAvatarFrameIds: [],
        tokenVersion: 0,
        createdAt: '2024-01-01',
      }
      const findAdmin = mock(() =>
        Promise.resolve(admin),
      ) as unknown as DrizzleUserRepository['findAdmin']
      mockRepo.findAdmin = findAdmin

      expect(await service.getAdminUser()).toEqual(admin)
      expect(findAdmin).toHaveBeenCalledTimes(1)
    })
  })

  describe('getOwnerProfile', () => {
    it('returns public profile fields for the admin user', async () => {
      const admin: UserDomain = {
        id: 'admin-1',
        login: 'Лешот',
        role: UserRole.ADMIN,
        profileImageUrl: '/api/avatar/admin-1?t=1',
        color: '#ff0000',
        hasCustomAvatar: true,
        avatarFrameId: 'admin',
        unlockedAvatarFrameIds: ['admin'],
        tokenVersion: 0,
        createdAt: '2024-01-01',
      }
      const findAdmin = mock(() =>
        Promise.resolve(admin),
      ) as unknown as DrizzleUserRepository['findAdmin']
      mockRepo.findAdmin = findAdmin

      const result = await service.getOwnerProfile()

      expect(result).toEqual({
        login: 'Лешот',
        profileImageUrl: '/api/avatar/admin-1?t=1',
        avatarFrameId: 'admin',
      })
      expect(findAdmin).toHaveBeenCalledTimes(1)
    })

    it('returns null when no admin exists', async () => {
      const findAdmin = mock(() =>
        Promise.resolve(null),
      ) as unknown as DrizzleUserRepository['findAdmin']
      mockRepo.findAdmin = findAdmin

      expect(await service.getOwnerProfile()).toBeNull()
    })
  })

  describe('deleteUserById', () => {
    it('deletes a user and emits an event', async () => {
      const user: UserDomain = {
        id: 'user-8',
        login: 'login-8',
        role: UserRole.ADMIN,
        profileImageUrl: 'url',
        color: '#888888',
        hasCustomAvatar: false,
        avatarFrameId: null,
        unlockedAvatarFrameIds: [],
        tokenVersion: 0,
        createdAt: '2024-01-09',
      }
      const findById = mock(() =>
        Promise.resolve(user),
      ) as unknown as DrizzleUserRepository['findById']
      const deleteById = mock(() =>
        Promise.resolve(),
      ) as unknown as DrizzleUserRepository['deleteById']
      mockRepo.findById = findById
      mockRepo.deleteById = deleteById

      await service.deleteUserById('user-8')

      expect(findById).toHaveBeenCalledWith('user-8')
      expect(deleteById).toHaveBeenCalledWith('user-8')
      expect(mockEventEmitter.emit).toHaveBeenCalledWith('update-users', {
        userId: 'user-8',
        action: 'deleted',
      })
    })

    it('throws NotFoundError when the user does not exist', async () => {
      const findById = mock(() =>
        Promise.resolve(null),
      ) as unknown as DrizzleUserRepository['findById']
      mockRepo.findById = findById

      await expect(service.deleteUserById('missing-id')).rejects.toThrow(NotFoundError)
      expect(mockRepo.deleteById).not.toHaveBeenCalled()
      expect(mockEventEmitter.emit).not.toHaveBeenCalled()
    })
  })

  describe('getLinkedAccounts', () => {
    it('delegates to repository.findAccountsByUserId', async () => {
      const accounts = [
        {
          id: 1,
          userId: 'user-1',
          platform: 'TWITCH' as const,
          platformUserId: 'twitch-123',
          platformLogin: 'twitchuser',
          platformAvatar: 'url',
          createdAt: '2024-01-10',
        },
      ]
      const findAccountsByUserId = mock(() =>
        Promise.resolve(accounts),
      ) as unknown as DrizzleUserRepository['findAccountsByUserId']
      mockRepo.findAccountsByUserId = findAccountsByUserId

      const result = await service.getLinkedAccounts('user-1')

      expect(result).toEqual(accounts)
      expect(findAccountsByUserId).toHaveBeenCalledWith('user-1')
    })
  })

  describe('linkPlatformAccount', () => {
    const linkData = {
      platform: AccountPlatform.TWITCH,
      platformUserId: 'twitch-1',
      platformLogin: 'twitch-login',
    }

    it('links the platform account when it is free', async () => {
      mockRepo.findByPlatformId = mock(() => Promise.resolve(null)) as any
      mockRepo.findAccountsByUserId = mock(() => Promise.resolve([])) as any
      mockRepo.linkPlatformAccount = mock(() => Promise.resolve()) as any

      const result = await service.linkPlatformAccount('user-1', linkData)

      expect(result).toEqual({ status: 'linked' })
      expect(mockRepo.linkPlatformAccount).toHaveBeenCalledWith('user-1', linkData)
    })

    it('returns conflict metadata when the platform account belongs to another regular user', async () => {
      mockRepo.findByPlatformId = mock(() =>
        Promise.resolve({ id: 'other-user', role: UserRole.USER }),
      ) as any
      mockRepo.findById = mock(() => Promise.resolve({ id: 'user-1', role: UserRole.USER })) as any
      mockRepo.linkPlatformAccount = mock(() => Promise.resolve()) as any

      const result = await service.linkPlatformAccount('user-1', linkData)

      expect(result).toEqual({
        status: 'conflict',
        existingUserId: 'other-user',
        platform: AccountPlatform.TWITCH,
        platformUserId: 'twitch-1',
      })
      expect(mockRepo.linkPlatformAccount).not.toHaveBeenCalled()
    })

    it('throws ForbiddenError when a conflict involves an admin account', async () => {
      mockRepo.findByPlatformId = mock(() =>
        Promise.resolve({ id: 'admin-user', role: UserRole.ADMIN }),
      ) as any
      mockRepo.findById = mock(() => Promise.resolve({ id: 'user-1', role: UserRole.USER })) as any
      mockRepo.linkPlatformAccount = mock(() => Promise.resolve()) as any

      await expect(service.linkPlatformAccount('user-1', linkData)).rejects.toThrow(ForbiddenError)
      expect(mockRepo.linkPlatformAccount).not.toHaveBeenCalled()
    })

    it('throws ConflictError when the same platform account is already linked to the current user', async () => {
      mockRepo.findByPlatformId = mock(() =>
        Promise.resolve({ id: 'user-1', role: UserRole.USER }),
      ) as any
      mockRepo.linkPlatformAccount = mock(() => Promise.resolve()) as any

      const error = await service
        .linkPlatformAccount('user-1', linkData)
        .catch((thrown: unknown) => thrown)

      expect(error).toBeInstanceOf(ConflictError)
      expect((error as ConflictError).statusCode).toBe(409)
      expect(mockRepo.linkPlatformAccount).not.toHaveBeenCalled()
    })

    it.each([
      AccountPlatform.TWITCH,
      AccountPlatform.KICK,
      AccountPlatform.TELEGRAM,
      AccountPlatform.GITHUB,
    ])(
      'throws ConflictError with status 409 when the user already has %s linked',
      async (platform) => {
        mockRepo.findByPlatformId = mock(() => Promise.resolve(null)) as any
        mockRepo.findAccountsByUserId = mock(() =>
          Promise.resolve([{ id: 1, userId: 'user-1', platform }]),
        ) as any
        mockRepo.linkPlatformAccount = mock(() => Promise.resolve()) as any

        const error = await service
          .linkPlatformAccount('user-1', { ...linkData, platform })
          .catch((thrown: unknown) => thrown)

        expect(error).toBeInstanceOf(ConflictError)
        expect((error as ConflictError).statusCode).toBe(409)
        expect(mockRepo.linkPlatformAccount).not.toHaveBeenCalled()
      },
    )
  })

  describe('deleteAvatar', () => {
    it('replaces the custom avatar with a generated one', async () => {
      const user: UserDomain = {
        id: 'user-8',
        login: 'login-8',
        role: UserRole.USER,
        profileImageUrl: '/api/avatar/user-8?t=old',
        color: '#888888',
        hasCustomAvatar: true,
        avatarFrameId: null,
        unlockedAvatarFrameIds: [],
        tokenVersion: 0,
        createdAt: '2024-01-09',
      }
      const updatedUser: UserDomain = {
        ...user,
        profileImageUrl: '/api/avatar/user-8?t=2',
        hasCustomAvatar: false,
        avatarFrameId: null,
        unlockedAvatarFrameIds: [],
      }
      mockRepo.findById = mock(() => Promise.resolve(user)) as any
      const update = mock(() => Promise.resolve(updatedUser)) as any
      mockRepo.update = update
      mockAvatarService.generateAndStoreDefaultAvatar = mock(() =>
        Promise.resolve('/api/avatar/user-8?t=2'),
      )

      const result = await service.deleteAvatar('user-8')

      expect(mockAvatarService.generateAndStoreDefaultAvatar).toHaveBeenCalledWith(
        'user-8',
        'login-8',
      )
      expect(update).toHaveBeenCalledWith('user-8', {
        profileImageUrl: '/api/avatar/user-8?t=2',
        hasCustomAvatar: false,
      })
      expect(result).toEqual(updatedUser)
      expect(mockEventEmitter.emit).toHaveBeenCalledWith('update-users', {
        userId: 'user-8',
        action: 'updated',
      })
    })

    it('keeps the custom avatar when generation fails', async () => {
      const user: UserDomain = {
        id: 'user-8',
        login: 'login-8',
        role: UserRole.USER,
        profileImageUrl: '/api/avatar/user-8?t=old',
        color: '#888888',
        hasCustomAvatar: true,
        avatarFrameId: null,
        unlockedAvatarFrameIds: [],
        tokenVersion: 0,
        createdAt: '2024-01-09',
      }
      mockRepo.findById = mock(() => Promise.resolve(user)) as any
      mockAvatarService.generateAndStoreDefaultAvatar = mock(() =>
        Promise.reject(new Error('s3 down')),
      )

      await expect(service.deleteAvatar('user-8')).rejects.toThrow('s3 down')
      expect(mockRepo.update).not.toHaveBeenCalled()
      expect(mockEventEmitter.emit).not.toHaveBeenCalled()
    })
  })

  describe('customization', () => {
    const user: UserDomain = {
      id: 'user-3',
      login: 'login-3',
      role: UserRole.USER,
      profileImageUrl: 'url',
      color: '#333333',
      hasCustomAvatar: false,
      avatarFrameId: null,
      unlockedAvatarFrameIds: [],
      tokenVersion: 0,
      createdAt: '2024-01-03',
    }

    it('opens the admin frame for an admin', async () => {
      mockRepo.findById = mock(() => Promise.resolve({ ...user, role: UserRole.ADMIN })) as any

      const state = await service.getCustomization('user-3')

      expect(state.unlockedAvatarFrameIds).toEqual(['admin'])
    })

    it('opens the streak frame from 30 wins in a row', async () => {
      mockStats.maxWordleStreak = mock(() => Promise.resolve(30))
      mockRepo.findById = mock(() => Promise.resolve(user)) as any

      const state = await service.getCustomization('user-3')

      expect(state.unlockedAvatarFrameIds).toEqual(['wordle-streak'])
    })

    it('does not open the streak frame below the threshold', async () => {
      mockStats.maxWordleStreak = mock(() => Promise.resolve(29))
      mockRepo.findById = mock(() => Promise.resolve(user)) as any

      const state = await service.getCustomization('user-3')

      expect(state.unlockedAvatarFrameIds).toEqual([])
    })

    it('opens the ratings frame from 100 ratings', async () => {
      mockRepo.findById = mock(() => Promise.resolve(user)) as any

      mockStats.countRatings = mock(() => Promise.resolve(99))
      expect((await service.getCustomization('user-3')).unlockedAvatarFrameIds).toEqual([])

      mockStats.countRatings = mock(() => Promise.resolve(100))
      expect((await service.getCustomization('user-3')).unlockedAvatarFrameIds).toEqual([
        'ratings-100',
      ])
    })

    it('persists newly earned frames and keeps the ones already unlocked', async () => {
      mockStats.countRatings = mock(() => Promise.resolve(150))
      const update = mock(() => Promise.resolve(user)) as any
      mockRepo.findById = mock(() =>
        Promise.resolve({ ...user, unlockedAvatarFrameIds: ['wordle-streak'] }),
      ) as any
      mockRepo.update = update

      const state = await service.getCustomization('user-3')

      expect(state.unlockedAvatarFrameIds).toEqual(['wordle-streak', 'ratings-100'])
      expect(update).toHaveBeenCalledWith('user-3', {
        unlockedAvatarFrameIds: ['wordle-streak', 'ratings-100'],
      })
    })

    it('keeps a frame unlocked after the condition no longer holds', async () => {
      mockStats.maxWordleStreak = mock(() => Promise.resolve(0))
      mockRepo.findById = mock(() =>
        Promise.resolve({ ...user, unlockedAvatarFrameIds: ['wordle-streak'] }),
      ) as any

      const state = await service.getCustomization('user-3')

      expect(state.unlockedAvatarFrameIds).toEqual(['wordle-streak'])
      expect(mockRepo.update).not.toHaveBeenCalled()
    })

    it('selects an unlocked frame and emits an update', async () => {
      const updatedUser: UserDomain = {
        ...user,
        avatarFrameId: 'admin',
        unlockedAvatarFrameIds: ['admin'],
      }
      const update = mock(() => Promise.resolve(updatedUser)) as any
      mockRepo.findById = mock(() => Promise.resolve({ ...user, role: UserRole.ADMIN })) as any
      mockRepo.update = update

      const result = await service.updateCustomization('user-3', {
        avatarFrameId: 'admin',
      })

      expect(update).toHaveBeenCalledWith('user-3', {
        avatarFrameId: 'admin',
      })
      expect(result).toEqual(updatedUser)
      expect(mockEventEmitter.emit).toHaveBeenCalledWith('update-users', {
        userId: 'user-3',
        action: 'updated',
      })
    })

    it('rejects a frame that is not unlocked yet', async () => {
      mockRepo.findById = mock(() => Promise.resolve(user)) as any

      await expect(
        service.updateCustomization('user-3', { avatarFrameId: 'wordle-streak' }),
      ).rejects.toThrow(ForbiddenError)
      expect(mockRepo.update).not.toHaveBeenCalled()
    })

    it('resets the frame with null', async () => {
      const current: UserDomain = {
        ...user,
        avatarFrameId: 'admin',
        role: UserRole.ADMIN,
        unlockedAvatarFrameIds: ['admin'],
      }
      const update = mock(() => Promise.resolve(user)) as any
      mockRepo.findById = mock(() => Promise.resolve(current)) as any
      mockRepo.update = update

      await service.updateCustomization('user-3', { avatarFrameId: null })

      expect(update).toHaveBeenCalledWith('user-3', {
        avatarFrameId: null,
      })
    })

    it('rejects an unknown user', async () => {
      mockRepo.findById = mock(() => Promise.resolve(null)) as any

      await expect(
        service.updateCustomization('missing', { avatarFrameId: 'admin' }),
      ).rejects.toThrow(NotFoundError)
      expect(mockRepo.update).not.toHaveBeenCalled()
    })
  })

  describe('updateLogin', () => {
    const user: UserDomain = {
      id: 'user-1',
      login: 'old-login',
      role: UserRole.USER,
      profileImageUrl: 'url',
      color: '#111111',
      hasCustomAvatar: false,
      avatarFrameId: null,
      unlockedAvatarFrameIds: [],
      tokenVersion: 0,
      createdAt: '2024-01-01',
    }

    it('rejects a login already used by another user', async () => {
      mockRepo.findByLogin = mock(() => Promise.resolve({ ...user, id: 'user-2' })) as any

      await expect(service.updateLogin('user-1', 'taken')).rejects.toThrow(ConflictError)
      expect(mockRepo.update).not.toHaveBeenCalled()
      expect(mockEventEmitter.emit).not.toHaveBeenCalled()
    })

    it('allows keeping the current login', async () => {
      mockRepo.findByLogin = mock(() => Promise.resolve(user)) as any
      mockRepo.findById = mock(() => Promise.resolve(user)) as any
      const update = mock(() => Promise.resolve(user)) as any
      mockRepo.update = update

      await service.updateLogin('user-1', 'old-login')

      expect(update).toHaveBeenCalledWith('user-1', { login: 'old-login' })
    })

    it('updates a free login', async () => {
      mockRepo.findByLogin = mock(() => Promise.resolve(null)) as any
      mockRepo.findById = mock(() => Promise.resolve(user)) as any
      const updated: UserDomain = { ...user, login: 'new-login' }
      const update = mock(() => Promise.resolve(updated)) as any
      mockRepo.update = update

      const result = await service.updateLogin('user-1', 'new-login')

      expect(update).toHaveBeenCalledWith('user-1', { login: 'new-login' })
      expect(result.login).toBe('new-login')
      expect(mockEventEmitter.emit).toHaveBeenCalledWith('update-users', {
        userId: 'user-1',
        action: 'updated',
      })
    })
  })

  describe('mergeUsers', () => {
    const targetUser: UserDomain = {
      id: 'user-1',
      login: 'target',
      role: UserRole.USER,
      profileImageUrl: 'url',
      color: '#111111',
      hasCustomAvatar: false,
      avatarFrameId: null,
      unlockedAvatarFrameIds: [],
      tokenVersion: 0,
      createdAt: '2024-01-01',
    }
    const sourceUser: UserDomain = {
      ...targetUser,
      id: 'user-2',
      login: 'source',
    }
    const mergeResult = {
      accountsMoved: 1,
      accountsDropped: 0,
      likesMoved: 2,
      likesDropped: 0,
      ratingsMoved: 0,
      ratingsDropped: 0,
      suggestionsMoved: 1,
      wordleGamesMoved: 3,
      wordleGamesDropped: 0,
    }

    it('rejects merging a user with themselves', async () => {
      await expect(service.mergeUsers('user-1', 'user-1')).rejects.toThrow(BadRequestError)
      expect(mockRepo.findById).not.toHaveBeenCalled()
      expect(mockRepo.mergeUsers).not.toHaveBeenCalled()
    })

    it('throws NotFoundError when a user is missing', async () => {
      mockRepo.findById = mock((id: string) =>
        Promise.resolve(id === 'user-1' ? targetUser : null),
      ) as any

      await expect(service.mergeUsers('user-1', 'missing')).rejects.toThrow(NotFoundError)
      expect(mockRepo.mergeUsers).not.toHaveBeenCalled()
    })

    it('merges the source into the target and emits updated and deleted events', async () => {
      mockRepo.findById = mock((id: string) =>
        Promise.resolve(id === 'user-1' ? targetUser : sourceUser),
      ) as any
      mockRepo.mergeUsers = mock(() => Promise.resolve(mergeResult)) as any

      const result = await service.mergeUsers('user-1', 'user-2')

      expect(result).toEqual(mergeResult)
      expect(mockRepo.mergeUsers).toHaveBeenCalledWith('user-1', 'user-2', undefined)
      expect(mockEventEmitter.emit).toHaveBeenCalledWith('update-users', {
        userId: 'user-1',
        action: 'updated',
      })
      expect(mockEventEmitter.emit).toHaveBeenCalledWith('update-users', {
        userId: 'user-2',
        action: 'deleted',
      })
    })

    it('rejects admin accounts when forbidAdmin is enabled', async () => {
      mockRepo.findById = mock((id: string) =>
        Promise.resolve(id === 'user-1' ? { ...targetUser, role: UserRole.ADMIN } : sourceUser),
      ) as any
      mockRepo.mergeUsers = mock(() => Promise.resolve(mergeResult)) as any

      await expect(service.mergeUsers('user-1', 'user-2', { forbidAdmin: true })).rejects.toThrow(
        ForbiddenError,
      )
      expect(mockRepo.mergeUsers).not.toHaveBeenCalled()
    })
  })

  describe('updateLogin', () => {
    it('throws NotFoundError when the user no longer exists', async () => {
      mockRepo.findByLogin = mock(() => Promise.resolve(null)) as any
      mockRepo.findById = mock(() => Promise.resolve(null)) as any

      await expect(service.updateLogin('missing-user', 'new-login')).rejects.toThrow(NotFoundError)
      expect(mockRepo.update).not.toHaveBeenCalled()
    })
  })
})

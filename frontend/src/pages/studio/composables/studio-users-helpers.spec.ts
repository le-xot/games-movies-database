import { describe, expect, it } from 'bun:test'
import { AccountPlatform, UserRole, type UserEntity } from '@/lib/api'
import {
  formatStudioFullDate,
  formatStudioShortDate,
} from '@/pages/studio/composables/studio-date-format'
import {
  computePlatformUserCounts,
  filterStudioUsers,
  sortUserAccounts,
} from '@/pages/studio/composables/studio-users-helpers'
import type { UserAccount } from '@/pages/studio/composables/use-studio-users'

function makeUser(overrides: Partial<UserEntity> & Pick<UserEntity, 'id' | 'login'>): UserEntity {
  return {
    role: UserRole.USER,
    profileImageUrl: '',
    color: '#ffffff',
    hasCustomAvatar: false,
    avatarFrameId: null,
    createdAt: '2026-01-10T10:00:00.000Z',
    ...overrides,
  }
}

function makeAccount(
  userId: string,
  platform: AccountPlatform,
  platformLogin: string,
  id = 1,
): UserAccount {
  return {
    id,
    userId,
    platform,
    platformUserId: `${platform}-${id}`,
    platformLogin,
    platformAvatar: null,
    createdAt: '2026-01-10T10:00:00.000Z',
  }
}

describe('studio-users-helpers', () => {
  const users: UserEntity[] = [
    makeUser({
      id: 'u-old',
      login: 'Satont',
      createdAt: '2025-12-01T10:00:00.000Z',
    }),
    makeUser({
      id: 'u-admin',
      login: 'Лешот',
      role: UserRole.ADMIN,
      createdAt: '2025-11-01T10:00:00.000Z',
    }),
    makeUser({
      id: 'u-new',
      login: 'drkappacat',
      createdAt: '2026-03-15T10:00:00.000Z',
    }),
  ]

  const accounts: Record<string, UserAccount[]> = {
    'u-old': [
      makeAccount('u-old', AccountPlatform.KICK, 'Satont', 1),
      makeAccount('u-old', AccountPlatform.TWITCH, 'justovich221337', 2),
    ],
    'u-admin': [
      makeAccount('u-admin', AccountPlatform.KICK, 'le_xot', 3),
      makeAccount('u-admin', AccountPlatform.TWITCH, 'etonelexot', 4),
      makeAccount('u-admin', AccountPlatform.TELEGRAM, 'le_xot', 5),
    ],
    'u-new': [
      makeAccount('u-new', AccountPlatform.TWITCH, 'drkappacat', 6),
      makeAccount('u-new', AccountPlatform.TELEGRAM, 'TrueKappa', 7),
    ],
  }

  it('sorts admins first and then newest registrations first', () => {
    const result = filterStudioUsers(users, accounts, { query: '', platform: 'all' })
    expect(result.map((u) => u.id)).toEqual(['u-admin', 'u-new', 'u-old'])
  })

  it('filters by linked platform', () => {
    const telegramUsers = filterStudioUsers(users, accounts, {
      query: '',
      platform: AccountPlatform.TELEGRAM,
    })
    expect(telegramUsers.map((u) => u.id)).toEqual(['u-admin', 'u-new'])

    const kickUsers = filterStudioUsers(users, accounts, {
      query: '',
      platform: AccountPlatform.KICK,
    })
    expect(kickUsers.map((u) => u.id)).toEqual(['u-admin', 'u-old'])
  })

  it('matches query against login, user id and platform login', () => {
    expect(
      filterStudioUsers(users, accounts, { query: 'justovich', platform: 'all' }).map((u) => u.id),
    ).toEqual(['u-old'])

    expect(
      filterStudioUsers(users, accounts, { query: 'u-new', platform: 'all' }).map((u) => u.id),
    ).toEqual(['u-new'])

    expect(
      filterStudioUsers(users, accounts, {
        query: 'truekappa',
        platform: AccountPlatform.TELEGRAM,
      }).map((u) => u.id),
    ).toEqual(['u-new'])
  })

  it('counts unique users per platform', () => {
    const duplicatedAccounts: Record<string, UserAccount[]> = {
      ...accounts,
      'u-old': [...accounts['u-old'], makeAccount('u-old', AccountPlatform.KICK, 'SatontAlt', 99)],
    }

    expect(computePlatformUserCounts(users, duplicatedAccounts)).toEqual({
      all: 3,
      byPlatform: {
        [AccountPlatform.TWITCH]: 3,
        [AccountPlatform.KICK]: 2,
        [AccountPlatform.TELEGRAM]: 2,
        [AccountPlatform.GITHUB]: 0,
      },
    })
  })

  it('sorts user accounts in fixed Twitch -> Telegram -> Kick -> GitHub order', () => {
    const raw = [
      makeAccount('u-admin', AccountPlatform.GITHUB, 'le-xot', 8),
      makeAccount('u-admin', AccountPlatform.KICK, 'le_xot', 3),
      makeAccount('u-admin', AccountPlatform.TELEGRAM, 'le_xot', 5),
      makeAccount('u-admin', AccountPlatform.TWITCH, 'etonelexot', 4),
    ]

    expect(sortUserAccounts(raw).map((acc) => acc.platform)).toEqual([
      AccountPlatform.TWITCH,
      AccountPlatform.TELEGRAM,
      AccountPlatform.KICK,
      AccountPlatform.GITHUB,
    ])
    expect(sortUserAccounts(undefined)).toEqual([])
  })

  it('formats valid and invalid dates safely', () => {
    expect(formatStudioShortDate('2026-03-15T10:00:00.000Z')).toMatch(/15.+2026/)
    expect(formatStudioShortDate('not-a-date')).toBe('—')
    expect(formatStudioFullDate('2026-03-15T10:00:00.000Z')).toMatch(/2026/)
    expect(formatStudioFullDate('not-a-date')).toBe('')
  })
})

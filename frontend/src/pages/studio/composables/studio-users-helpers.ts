import { AccountPlatform, UserRole } from '@/lib/api'
import {
  formatStudioFullDate,
  formatStudioShortDate,
} from '@/pages/studio/composables/studio-date-format'
import type { UserEntity } from '@/lib/api'
import type { UserAccount } from '@/pages/studio/composables/use-studio-users'

export const STUDIO_PLATFORM_ORDER: readonly AccountPlatform[] = [
  AccountPlatform.TWITCH,
  AccountPlatform.TELEGRAM,
  AccountPlatform.KICK,
  AccountPlatform.GITHUB,
]

const PLATFORM_RANK = new Map<AccountPlatform, number>(
  STUDIO_PLATFORM_ORDER.map((platform, index) => [platform, index]),
)

export function sortUserAccounts(accounts: readonly UserAccount[] | undefined): UserAccount[] {
  if (!accounts?.length) return []
  return [...accounts].sort(
    (a, b) => (PLATFORM_RANK.get(a.platform) ?? 99) - (PLATFORM_RANK.get(b.platform) ?? 99),
  )
}

export type StudioUsersPlatformFilter = 'all' | AccountPlatform

export interface StudioUsersFilterOptions {
  query: string
  platform: StudioUsersPlatformFilter
}

export interface PlatformUserCounts {
  all: number
  byPlatform: Record<AccountPlatform, number>
}

export function computePlatformUserCounts(
  users: readonly UserEntity[],
  accounts: Readonly<Record<string, UserAccount[]>>,
): PlatformUserCounts {
  const byPlatform: Record<AccountPlatform, number> = {
    [AccountPlatform.TWITCH]: 0,
    [AccountPlatform.KICK]: 0,
    [AccountPlatform.TELEGRAM]: 0,
    [AccountPlatform.GITHUB]: 0,
  }

  for (const user of users) {
    const userPlatforms = new Set((accounts[user.id] ?? []).map((acc) => acc.platform))
    for (const platform of userPlatforms) {
      byPlatform[platform] += 1
    }
  }

  return {
    all: users.length,
    byPlatform,
  }
}

export function filterStudioUsers(
  users: readonly UserEntity[],
  accounts: Readonly<Record<string, UserAccount[]>>,
  options: StudioUsersFilterOptions,
): UserEntity[] {
  const needle = options.query.trim().toLowerCase()

  const filtered = users.filter((user) => {
    const userAccounts = accounts[user.id] ?? []

    if (
      options.platform !== 'all' &&
      !userAccounts.some((acc) => acc.platform === options.platform)
    ) {
      return false
    }

    if (!needle) return true

    if (user.login.toLowerCase().includes(needle)) return true
    if (user.id.toLowerCase().includes(needle)) return true

    return userAccounts.some((acc) => acc.platformLogin.toLowerCase().includes(needle))
  })

  return filtered.sort((a, b) => {
    const aAdmin = a.role === UserRole.ADMIN ? 1 : 0
    const bAdmin = b.role === UserRole.ADMIN ? 1 : 0
    if (aAdmin !== bAdmin) return bAdmin - aAdmin

    const aTime = Date.parse(a.createdAt)
    const bTime = Date.parse(b.createdAt)
    if (Number.isFinite(aTime) && Number.isFinite(bTime) && aTime !== bTime) {
      return bTime - aTime
    }

    return a.login.localeCompare(b.login, 'ru')
  })
}

export function formatUserShortDate(iso: string): string {
  return formatStudioShortDate(iso)
}

export function formatUserFullDate(iso: string): string {
  return formatStudioFullDate(iso)
}

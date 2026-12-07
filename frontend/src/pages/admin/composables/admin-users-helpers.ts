import { AccountPlatform, UserRole } from '@/lib/api'
import type { UserEntity } from '@/lib/api'
import type { UserAccount } from '@/pages/admin/composables/use-admin-users'

export const ADMIN_PLATFORM_ORDER: readonly AccountPlatform[] = [
  AccountPlatform.TWITCH,
  AccountPlatform.TELEGRAM,
  AccountPlatform.KICK,
]

const PLATFORM_RANK = new Map<AccountPlatform, number>(
  ADMIN_PLATFORM_ORDER.map((platform, index) => [platform, index]),
)

export function sortUserAccounts(accounts: readonly UserAccount[] | undefined): UserAccount[] {
  if (!accounts?.length) return []
  return [...accounts].sort(
    (a, b) => (PLATFORM_RANK.get(a.platform) ?? 99) - (PLATFORM_RANK.get(b.platform) ?? 99),
  )
}

export type AdminUsersPlatformFilter = 'all' | AccountPlatform

export interface AdminUsersFilterOptions {
  query: string
  platform: AdminUsersPlatformFilter
}

export interface PlatformUserCounts {
  all: number
  byPlatform: Record<AccountPlatform, number>
}

const shortDateFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

const fullDateFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

export function computePlatformUserCounts(
  users: readonly UserEntity[],
  accounts: Readonly<Record<string, UserAccount[]>>,
): PlatformUserCounts {
  const byPlatform: Record<AccountPlatform, number> = {
    [AccountPlatform.TWITCH]: 0,
    [AccountPlatform.KICK]: 0,
    [AccountPlatform.TELEGRAM]: 0,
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

export function filterAdminUsers(
  users: readonly UserEntity[],
  accounts: Readonly<Record<string, UserAccount[]>>,
  options: AdminUsersFilterOptions,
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
  const timestamp = Date.parse(iso)
  if (!Number.isFinite(timestamp)) return '—'
  return shortDateFormatter.format(timestamp).replace(/\s*г\.$/, '')
}

export function formatUserFullDate(iso: string): string {
  const timestamp = Date.parse(iso)
  if (!Number.isFinite(timestamp)) return ''
  return fullDateFormatter.format(timestamp)
}

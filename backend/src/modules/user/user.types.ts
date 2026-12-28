import type { AccountPlatform, UserRole } from '@gmdb/contract'
import type { SelectRow } from '@gmdb/database'

export interface CreateUserData {
  login: string
  role: UserRole
  profileImageUrl: string
  color: string
  platform: AccountPlatform
  platformUserId: string
  platformLogin: string
  platformAvatar?: string | undefined
}

export interface UpdateUserData {
  login?: string | undefined
  role?: UserRole | undefined
  profileImageUrl?: string | undefined
  color?: string | undefined
  hasCustomAvatar?: boolean | undefined
  avatarFrameId?: string | null | undefined
  unlockedAvatarFrameIds?: string[] | undefined
}

/** Правка косметики: отсутствие поля = не менять, `null` = сбросить. */
export interface UpdateCustomizationData {
  avatarFrameId?: string | null | undefined
}

/** Состояние косметики для аккаунт-диалога: что выбрано и что уже открыто. */
export interface UserCustomization {
  avatarFrameId: string | null
  unlockedAvatarFrameIds: string[]
}

export interface LinkPlatformData {
  platform: AccountPlatform
  platformUserId: string
  platformLogin: string
  platformAvatar?: string | undefined
}

export type LinkPlatformResult =
  | { status: 'linked' }
  | {
      status: 'conflict'
      existingUserId: string
      platform: AccountPlatform
      platformUserId: string
    }

export interface MergeUsersOptions {
  /** Запретить слияние, если хотя бы один из аккаунтов имеет роль `ADMIN`. */
  forbidAdmin?: boolean
  /** Проверить под `FOR UPDATE`, что доказанная через OAuth привязка всё ещё принадлежит этому аккаунту. */
  requiredAccountOwnership?: {
    userId: string
    platform: AccountPlatform
    platformUserId: string
  }
}

export interface MergeAccountSummary {
  id: string
  login: string
  profileImageUrl: string
  avatarFrameId: string | null
  createdAt: string
  accounts: Array<{
    platform: AccountPlatform
    platformLogin: string
  }>
  stats: {
    ratingsCount: number
    likesCount: number
    suggestionsCount: number
    wordleGamesCount: number
    cocktailBarCount: number
    hasTelegramNotifications: boolean
    unlockedFramesCount: number
  }
}

export interface PendingMergeConflicts {
  platforms: AccountPlatform[]
  overlappingRatings: number
  overlappingLikes: number
  overlappingWordleGames: number
  bothHaveTelegramNotifications: boolean
}

export interface MergePreviewData {
  currentRole: UserRole
  otherRole: UserRole
  current: MergeAccountSummary
  other: MergeAccountSummary
  conflicts: PendingMergeConflicts
}

export type UserAccount = SelectRow<'userAccounts'>

export interface MergeUsersResult {
  accountsMoved: number
  accountsDropped: number
  likesMoved: number
  likesDropped: number
  ratingsMoved: number
  ratingsDropped: number
  suggestionsMoved: number
  wordleGamesMoved: number
  wordleGamesDropped: number
}

export type UserDomain = SelectRow<'users'>

export type UserWithAccounts = UserDomain & {
  accounts: UserAccount[]
}

export type OwnerProfileDomain = Pick<UserDomain, 'login' | 'profileImageUrl' | 'avatarFrameId'>

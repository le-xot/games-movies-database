import { GitHubIcon, KickIcon, TelegramIcon, TwitchIcon } from 'vue3-simple-icons'
import { AccountPlatform } from '@/lib/api'
import type { Component } from 'vue'

export type PlatformSlug = 'twitch' | 'kick' | 'telegram' | 'github'

export interface PlatformMeta {
  platform: AccountPlatform
  slug: PlatformSlug
  label: string
  icon: Component
  badgeClass: string
  textClass: string
  iconClass: string
}

/**
 * Единственный источник визуальных метаданных платформ входа (иконка, подпись,
 * фирменный акцент и OAuth-слаг) для диалога входа, привязанных аккаунтов и админки.
 */
export const PLATFORM_REGISTRY = {
  [AccountPlatform.TWITCH]: {
    platform: AccountPlatform.TWITCH,
    slug: 'twitch',
    label: 'Twitch',
    icon: TwitchIcon,
    badgeClass: 'bg-[#9146FF]/15 text-[#A970FF]',
    textClass: 'text-[#A970FF]',
    iconClass: 'size-4',
  },
  [AccountPlatform.KICK]: {
    platform: AccountPlatform.KICK,
    slug: 'kick',
    label: 'Kick',
    icon: KickIcon,
    badgeClass: 'bg-[#53FC18]/12 text-[#53FC18]',
    textClass: 'text-[#53FC18]',
    iconClass: 'size-3.5',
  },
  [AccountPlatform.TELEGRAM]: {
    platform: AccountPlatform.TELEGRAM,
    slug: 'telegram',
    label: 'Telegram',
    icon: TelegramIcon,
    badgeClass: 'bg-[#26A5E4]/15 text-[#38BDF8]',
    textClass: 'text-[#38BDF8]',
    iconClass: 'size-4',
  },
  [AccountPlatform.GITHUB]: {
    platform: AccountPlatform.GITHUB,
    slug: 'github',
    label: 'GitHub',
    icon: GitHubIcon,
    badgeClass: 'bg-white/[0.12] text-zinc-100',
    textClass: 'text-zinc-200',
    iconClass: 'size-4',
  },
} as const satisfies Record<AccountPlatform, PlatformMeta>

export const LOGIN_PLATFORMS: readonly PlatformMeta[] = [
  PLATFORM_REGISTRY[AccountPlatform.TWITCH],
  PLATFORM_REGISTRY[AccountPlatform.KICK],
  PLATFORM_REGISTRY[AccountPlatform.TELEGRAM],
  PLATFORM_REGISTRY[AccountPlatform.GITHUB],
]

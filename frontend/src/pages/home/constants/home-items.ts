import { Cpu, LibraryBig } from '@lucide/vue'
import {
  DiscordIcon,
  GitHubIcon,
  SteamIcon,
  TelegramIcon,
  TwitchIcon,
  YouTubeIcon,
} from 'vue3-simple-icons'
import { ROUTER_PATHS } from '@/router/router-paths'
import type { Component } from 'vue'

export interface GridItem {
  title: string
  description: string
  path: string
  color: string
  external?: boolean
  icon: Component
}

export const HOME_GRID_ITEMS: readonly GridItem[] = [
  {
    title: 'Кладовка',
    description: 'База данных игр и кинолент',
    path: ROUTER_PATHS.dbSuggestion,
    color: '#166534',
    icon: LibraryBig,
  },
  {
    title: 'Железяки',
    description: 'Конфигурация компьютера и периферия',
    path: ROUTER_PATHS.pc,
    color: '#925f0d',
    icon: Cpu,
  },
  {
    title: 'Telegram',
    description: 'Быстрый способ достучаться',
    path: 'https://t.me/le_xot',
    color: '#0077b6',
    external: true,
    icon: TelegramIcon,
  },
  {
    title: 'GitHub',
    description: 'Код, который иногда работает',
    path: 'https://github.com/le-xot',
    color: '#181717',
    external: true,
    icon: GitHubIcon,
  },
  {
    title: 'Steam',
    description: 'Архив пиксельных приключений',
    path: 'https://steamcommunity.com/id/le_xot',
    color: '#0a0a0a',
    external: true,
    icon: SteamIcon,
  },
  {
    title: 'Discord',
    description: 'Деревня «Лешотово»',
    path: 'https://twir.app/s/lexotovo',
    color: '#5865F2',
    external: true,
    icon: DiscordIcon,
  },
  {
    title: 'Twitch',
    description: 'Стримлю, когда не ленюсь',
    path: 'https://www.twitch.tv/etonelexot',
    color: '#9146FF',
    external: true,
    icon: TwitchIcon,
  },
  {
    title: 'YouTube',
    description: 'Канал прямиком из эпохи летсплеев',
    path: 'https://www.youtube.com/@le_xot',
    color: '#dc2626',
    external: true,
    icon: YouTubeIcon,
  },
]

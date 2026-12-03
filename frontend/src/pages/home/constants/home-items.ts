import { Cpu, LibraryBig, Martini, Puzzle } from '@lucide/vue'
import { h, type VNode } from 'vue'
import {
  DiscordIcon,
  GitHubIcon,
  SteamIcon,
  TelegramIcon,
  TwitchIcon,
  YouTubeIcon,
} from 'vue3-simple-icons'
import { ROUTER_PATHS } from '@/router/router-paths'

export interface GridItem {
  title: string
  description: string
  path: string
  color: string
  external?: boolean
  icon: VNode
}

/** Основные пространства и разделы самого сайта (2×2 рядом с фото на главной). */
export const HOME_APP_ITEMS: GridItem[] = [
  {
    title: 'Кладовка',
    description: 'База данных игр, кино и оценок',
    path: ROUTER_PATHS.dbSuggestion,
    color: '#166534',
    icon: h(LibraryBig),
  },
  {
    title: 'Бар',
    description: 'Домашняя полка и рецепты коктейлей',
    path: ROUTER_PATHS.bar,
    color: '#92400e',
    icon: h(Martini),
  },
  {
    title: 'Вордли',
    description: 'Слово дня, тренировка и таблица лидеров',
    path: ROUTER_PATHS.wordle,
    color: '#5b21b6',
    icon: h(Puzzle),
  },
  {
    title: 'Железяки',
    description: 'Конфигурация компьютера и периферия',
    path: ROUTER_PATHS.pc,
    color: '#3f3f46',
    icon: h(Cpu),
  },
]

/** Внешние площадки и контакты — отдельный ряд под основными разделами. */
export const HOME_SOCIAL_ITEMS: GridItem[] = [
  {
    title: 'Telegram',
    description: 'Быстрый способ достучаться',
    path: 'https://t.me/le_xot',
    color: '#26A5E4',
    external: true,
    icon: h(TelegramIcon),
  },
  {
    title: 'GitHub',
    description: 'Код, который иногда работает',
    path: 'https://github.com/le-xot',
    color: '#181717',
    external: true,
    icon: h(GitHubIcon),
  },
  {
    title: 'Steam',
    description: 'Архив пиксельных приключений',
    path: 'https://steamcommunity.com/id/le_xot',
    color: '#000000',
    external: true,
    icon: h(SteamIcon),
  },
  {
    title: 'Discord',
    description: 'Деревня "Лешотово"',
    path: 'https://twir.app/s/lexotovo',
    color: '#5865F2',
    external: true,
    icon: h(DiscordIcon),
  },
  {
    title: 'Twitch',
    description: 'Стримлю, когда не ленюсь',
    path: 'https://www.twitch.tv/etonelexot',
    color: '#9146FF',
    external: true,
    icon: h(TwitchIcon),
  },
  {
    title: 'YouTube',
    description: 'Канал, прямиком из эпохи летсплеев',
    path: 'https://www.youtube.com/@le_xot',
    color: '#FF0000',
    external: true,
    icon: h(YouTubeIcon),
  },
]

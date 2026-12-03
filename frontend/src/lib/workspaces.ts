import {
  ChartPie,
  Cpu,
  Gamepad2,
  HandPlatter,
  HouseIcon,
  LibraryBig,
  Martini,
  Merge,
  Puzzle,
  Shield,
  Star,
  Users,
} from '@lucide/vue'
import { NAV_GENRES } from '@/lib/genre-registry'
import { ROUTER_PATHS, type RouterPath } from '@/router/router-paths'
import type { Component } from 'vue'

export type WorkspaceId = 'db' | 'bar' | 'wordle' | 'admin'

export interface NavItemEntry {
  name: string
  icon: Component
  path: RouterPath
  /** Контекст для глобального поиска (Command Palette). */
  workspaceLabel?: string
  /** Дополнительные имена маршрутов, при которых пункт считается активным. */
  activeRouteNames?: readonly string[]
  requiresAdmin?: boolean
  requiresAuth?: boolean
  hideForAdmin?: boolean
}

export interface NavSectionEntry {
  label?: string
  items: NavItemEntry[]
}

export interface WorkspaceEntry {
  id: WorkspaceId
  label: string
  description: string
  icon: Component
  /** Префикс пути, по которому пространство опознаётся в роутере. */
  pathPrefix: string
  /** Точка входа при клике на вкладку пространства. */
  entryPath: RouterPath
  /** Акцентный цвет иконки и индикатора активного пространства. */
  accentIconClass: string
  accentActiveClass: string
  accentBadgeClass: string
  /** Ширина контентной области: каталогу нужен широкий экран, инструментам — сфокусированный. */
  contentWidth: 'wide' | 'focused' | 'game'
  requiresAdmin?: boolean
  /** Подразделы в контекстном сайдбаре. Пустой массив = полноширинный режим без сайдбара. */
  sections: NavSectionEntry[]
}

export const DB_NAV_SECTIONS: NavSectionEntry[] = [
  {
    items: [
      {
        name: 'Советы',
        icon: HandPlatter,
        path: ROUTER_PATHS.dbSuggestion,
        workspaceLabel: 'Кладовка',
      },
    ],
  },
  {
    label: 'Каталог',
    items: NAV_GENRES.map((entry) => ({
      name: entry.label,
      icon: entry.icon,
      path: entry.path as RouterPath,
      workspaceLabel: 'Кладовка',
    })),
  },
  {
    label: 'Оценки',
    items: [
      {
        name: 'Мои оценки',
        icon: Star,
        path: ROUTER_PATHS.myRatings,
        workspaceLabel: 'Кладовка',
        requiresAuth: true,
        hideForAdmin: true,
      },
      {
        name: 'Друзья',
        icon: Users,
        path: ROUTER_PATHS.friends,
        workspaceLabel: 'Кладовка',
        activeRouteNames: ['user-ratings'],
      },
      {
        name: 'Статистика',
        icon: ChartPie,
        path: ROUTER_PATHS.dbStats,
        workspaceLabel: 'Кладовка',
      },
    ],
  },
]

export const ADMIN_NAV_SECTIONS: NavSectionEntry[] = [
  {
    label: 'Управление',
    items: [
      {
        name: 'Пользователи',
        icon: Users,
        path: ROUTER_PATHS.adminUsers,
        workspaceLabel: 'Админка',
        requiresAdmin: true,
      },
      {
        name: 'Склейка аккаунтов',
        icon: Merge,
        path: ROUTER_PATHS.adminMerge,
        workspaceLabel: 'Админка',
        requiresAdmin: true,
      },
      {
        name: 'Steam Sync',
        icon: Gamepad2,
        path: ROUTER_PATHS.adminSteam,
        workspaceLabel: 'Админка',
        requiresAdmin: true,
      },
    ],
  },
]

/**
 * Единственный источник правды для верхнеуровневых пространств сайта:
 * Кладовка (просмотр оценок), Бар (коктейли), Вордли и Админка.
 * Верхний переключатель, контекстный сайдбар, мобильная навигация и Command Palette
 * строятся из этого реестра.
 */
export const WORKSPACE_REGISTRY = {
  db: {
    id: 'db',
    label: 'Кладовка',
    description: 'Оценки игр, кино, сериалов и аниме',
    icon: LibraryBig,
    pathPrefix: ROUTER_PATHS.db,
    entryPath: ROUTER_PATHS.dbSuggestion,
    accentIconClass: 'text-emerald-400',
    accentActiveClass: 'bg-emerald-500/15 text-foreground ring-1 ring-inset ring-emerald-500/30',
    accentBadgeClass: 'bg-emerald-500',
    contentWidth: 'wide',
    sections: DB_NAV_SECTIONS,
  },
  bar: {
    id: 'bar',
    label: 'Бар',
    description: 'Домашний бар и подбор коктейлей',
    icon: Martini,
    pathPrefix: ROUTER_PATHS.bar,
    entryPath: ROUTER_PATHS.bar,
    accentIconClass: 'text-amber-400',
    accentActiveClass: 'bg-amber-500/15 text-foreground ring-1 ring-inset ring-amber-500/30',
    accentBadgeClass: 'bg-amber-500',
    contentWidth: 'focused',
    sections: [],
  },
  wordle: {
    id: 'wordle',
    label: 'Вордли',
    description: 'Слово дня, тренировка и таблица лидеров',
    icon: Puzzle,
    pathPrefix: ROUTER_PATHS.wordle,
    entryPath: ROUTER_PATHS.wordle,
    accentIconClass: 'text-violet-400',
    accentActiveClass: 'bg-violet-500/15 text-foreground ring-1 ring-inset ring-violet-500/30',
    accentBadgeClass: 'bg-violet-500',
    contentWidth: 'game',
    sections: [],
  },
  admin: {
    id: 'admin',
    label: 'Админка',
    description: 'Пользователи, склейка аккаунтов и Steam Sync',
    icon: Shield,
    pathPrefix: ROUTER_PATHS.admin,
    entryPath: ROUTER_PATHS.adminUsers,
    accentIconClass: 'text-rose-400',
    accentActiveClass: 'bg-rose-500/15 text-rose-100 ring-1 ring-inset ring-rose-500/35',
    accentBadgeClass: 'bg-rose-500',
    contentWidth: 'focused',
    requiresAdmin: true,
    sections: ADMIN_NAV_SECTIONS,
  },
} as const satisfies Record<WorkspaceId, WorkspaceEntry>

export const WORKSPACES: readonly WorkspaceEntry[] = [
  WORKSPACE_REGISTRY.db,
  WORKSPACE_REGISTRY.bar,
  WORKSPACE_REGISTRY.wordle,
  WORKSPACE_REGISTRY.admin,
]

/** Дополнительные маршруты сайта для глобального поиска (Command Palette). */
export const SITE_NAV_ITEMS: readonly NavItemEntry[] = [
  { name: 'Бар', icon: Martini, path: ROUTER_PATHS.bar, workspaceLabel: 'Разделы' },
  { name: 'Вордли', icon: Puzzle, path: ROUTER_PATHS.wordle, workspaceLabel: 'Разделы' },
  { name: 'Железяки', icon: Cpu, path: ROUTER_PATHS.pc, workspaceLabel: 'Сайт' },
  { name: 'На главную', icon: HouseIcon, path: ROUTER_PATHS.home, workspaceLabel: 'Сайт' },
]

/** Определяет активное пространство по текущему URL-пути. */
export function resolveWorkspace(path: string): WorkspaceEntry {
  const normalized = path.split(/[?#]/, 1)[0] ?? '/'

  for (const workspace of WORKSPACES) {
    if (normalized === workspace.pathPrefix || normalized.startsWith(`${workspace.pathPrefix}/`)) {
      return workspace
    }
  }

  return WORKSPACE_REGISTRY.db
}

export interface NavVisibilityContext {
  isLoggedIn: boolean
  isRealAdmin: boolean
}

export function isNavItemVisible(item: NavItemEntry, ctx: NavVisibilityContext): boolean {
  if (item.requiresAdmin && !ctx.isRealAdmin) return false
  if (item.requiresAuth && !ctx.isLoggedIn) return false
  if (item.hideForAdmin && ctx.isRealAdmin) return false
  return true
}

export function isWorkspaceVisible(workspace: WorkspaceEntry, ctx: NavVisibilityContext): boolean {
  return !workspace.requiresAdmin || ctx.isRealAdmin
}

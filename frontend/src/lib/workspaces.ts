import {
  Box,
  ChartPie,
  Cpu,
  Database,
  FileCode2,
  Gamepad2,
  HandPlatter,
  HouseIcon,
  Inbox,
  LayoutDashboard,
  LibraryBig,
  Martini,
  Merge,
  Puzzle,
  Star,
  Users,
} from '@lucide/vue'
import { NAV_GENRES } from '@/lib/genre-registry'
import { ROUTER_PATHS, type RouterPath } from '@/router/router-paths'
import type { Component } from 'vue'

export type WorkspaceId = 'db' | 'prints' | 'bar' | 'wordle' | 'studio'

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
  /** Ширина контентной области: каталогу нужен широкий экран, инструментам — сфокусированный. */
  contentWidth: 'wide' | 'focused' | 'game'
  requiresAdmin?: boolean
  /** Специализированное дерево навигации внутри штатного AppSidebar. */
  customSidebar?: 'prints'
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

export const STUDIO_NAV_SECTIONS: NavSectionEntry[] = [
  {
    label: 'Контент',
    items: [
      {
        name: 'Записи',
        icon: Database,
        path: ROUTER_PATHS.studioRecords,
        workspaceLabel: 'Студия',
        requiresAdmin: true,
      },
      {
        name: 'Разбор советов',
        icon: Inbox,
        path: ROUTER_PATHS.studioSuggestions,
        workspaceLabel: 'Студия',
        requiresAdmin: true,
      },
    ],
  },
  {
    label: 'Управление',
    items: [
      {
        name: 'Пользователи',
        icon: Users,
        path: ROUTER_PATHS.studioUsers,
        workspaceLabel: 'Студия',
        requiresAdmin: true,
      },
      {
        name: 'Склейка аккаунтов',
        icon: Merge,
        path: ROUTER_PATHS.studioMerge,
        workspaceLabel: 'Студия',
        requiresAdmin: true,
      },
      {
        name: 'Steam Sync',
        icon: Gamepad2,
        path: ROUTER_PATHS.studioSteam,
        workspaceLabel: 'Студия',
        requiresAdmin: true,
      },
      {
        name: 'Артефакты',
        icon: FileCode2,
        path: ROUTER_PATHS.studioArtifacts,
        workspaceLabel: 'Студия',
        requiresAdmin: true,
      },
    ],
  },
]

/**
 * Единственный источник правды для верхнеуровневых пространств сайта:
 * Кладовка (публичная медиатека), Бар (коктейли), Вордли и Студия (управление для владельца).
 * Свитчер разделов в шапке, контекстный сайдбар, мобильная навигация и Command Palette
 * строятся из этого реестра.
 */
export const WORKSPACE_REGISTRY = {
  db: {
    id: 'db',
    label: 'Кладовка',
    description: 'Игры, кино, советы и оценки друзей',
    icon: LibraryBig,
    pathPrefix: ROUTER_PATHS.db,
    entryPath: ROUTER_PATHS.dbSuggestion,
    accentIconClass: 'text-emerald-400',
    accentActiveClass: 'bg-emerald-500/15 text-foreground ring-1 ring-inset ring-emerald-500/30',
    contentWidth: 'wide',
    sections: DB_NAV_SECTIONS,
  },
  prints: {
    id: 'prints',
    label: '3D-мастерская',
    description: 'Коллекция 3D-принтов, папок и билд-файлов',
    icon: Box,
    pathPrefix: ROUTER_PATHS.prints,
    entryPath: ROUTER_PATHS.prints,
    accentIconClass: 'text-sky-400',
    accentActiveClass: 'bg-sky-500/15 text-foreground ring-1 ring-inset ring-sky-500/30',
    contentWidth: 'wide',
    customSidebar: 'prints',
    sections: [],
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
    contentWidth: 'game',
    sections: [],
  },
  studio: {
    id: 'studio',
    label: 'Студия',
    description: 'Записи, разбор советов, пользователи, Steam и артефакты',
    icon: LayoutDashboard,
    pathPrefix: ROUTER_PATHS.studio,
    entryPath: ROUTER_PATHS.studioRecords,
    accentIconClass: 'text-foreground',
    accentActiveClass: 'bg-white/[0.1] text-foreground ring-1 ring-inset ring-white/20',
    contentWidth: 'focused',
    requiresAdmin: true,
    sections: STUDIO_NAV_SECTIONS,
  },
} as const satisfies Record<WorkspaceId, WorkspaceEntry>

export const WORKSPACES: readonly WorkspaceEntry[] = [
  WORKSPACE_REGISTRY.db,
  WORKSPACE_REGISTRY.prints,
  WORKSPACE_REGISTRY.bar,
  WORKSPACE_REGISTRY.wordle,
  WORKSPACE_REGISTRY.studio,
]

/** Дополнительные маршруты сайта вне оболочки пространств — для свитчера и Command Palette. */
export const SITE_NAV_ITEMS: readonly NavItemEntry[] = [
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

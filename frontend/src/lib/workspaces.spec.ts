import { describe, expect, it } from 'bun:test'
import {
  ADMIN_NAV_SECTIONS,
  DB_NAV_SECTIONS,
  isNavItemVisible,
  isWorkspaceVisible,
  resolveWorkspace,
  WORKSPACE_REGISTRY,
  WORKSPACES,
} from '@/lib/workspaces'
import { ROUTER_PATHS } from '@/router/router-paths'

describe('workspaces registry', () => {
  it('содержит все 4 пространства с уникальными префиксами и точками входа', () => {
    const ids = WORKSPACES.map((w) => w.id)
    const prefixes = WORKSPACES.map((w) => w.pathPrefix)
    const entries = WORKSPACES.map((w) => w.entryPath)

    expect(ids).toEqual(['db', 'bar', 'wordle', 'admin'])
    expect(new Set(prefixes).size).toBe(prefixes.length)
    expect(new Set(entries).size).toBe(entries.length)
  })

  it('разводит Бар и Вордли в полноширинный режим без контекстного сайдбара', () => {
    expect(WORKSPACE_REGISTRY.db.sections.length).toBeGreaterThan(0)
    expect(WORKSPACE_REGISTRY.admin.sections.length).toBeGreaterThan(0)
    expect(WORKSPACE_REGISTRY.bar.sections).toEqual([])
    expect(WORKSPACE_REGISTRY.wordle.sections).toEqual([])
  })

  it('не смешивает Бар, Вордли и Админку в навигации Кладовки', () => {
    const dbPaths = DB_NAV_SECTIONS.flatMap((section) => section.items.map((item) => item.path))

    expect(dbPaths).not.toContain(ROUTER_PATHS.bar)
    expect(dbPaths).not.toContain(ROUTER_PATHS.wordle)
    expect(dbPaths).not.toContain(ROUTER_PATHS.admin)
    expect(dbPaths).not.toContain(ROUTER_PATHS.adminUsers)
    expect(dbPaths).not.toContain(ROUTER_PATHS.home)
  })

  it('разделяет Админку на отдельные рабочие разделы', () => {
    const adminPaths = ADMIN_NAV_SECTIONS.flatMap((section) =>
      section.items.map((item) => item.path),
    )

    expect(adminPaths).toEqual([
      ROUTER_PATHS.adminUsers,
      ROUTER_PATHS.adminMerge,
      ROUTER_PATHS.adminSteam,
    ])
  })

  it('определяет активное пространство по пути', () => {
    expect(resolveWorkspace('/db/games').id).toBe('db')
    expect(resolveWorkspace('/db/users/abc/ratings').id).toBe('db')
    expect(resolveWorkspace('/bar').id).toBe('bar')
    expect(resolveWorkspace('/wordle').id).toBe('wordle')
    expect(resolveWorkspace('/admin/users').id).toBe('admin')
    expect(resolveWorkspace('/admin/steam').id).toBe('admin')
  })

  it('скрывает Админку от гостей и обычных пользователей', () => {
    const guest = { isLoggedIn: false, isRealAdmin: false }
    const user = { isLoggedIn: true, isRealAdmin: false }
    const admin = { isLoggedIn: true, isRealAdmin: true }

    expect(isWorkspaceVisible(WORKSPACE_REGISTRY.admin, guest)).toBe(false)
    expect(isWorkspaceVisible(WORKSPACE_REGISTRY.admin, user)).toBe(false)
    expect(isWorkspaceVisible(WORKSPACE_REGISTRY.admin, admin)).toBe(true)

    const myRatings = DB_NAV_SECTIONS.flatMap((s) => s.items).find(
      (i) => i.path === ROUTER_PATHS.myRatings,
    )!
    expect(isNavItemVisible(myRatings, guest)).toBe(false)
    expect(isNavItemVisible(myRatings, user)).toBe(true)
    expect(isNavItemVisible(myRatings, admin)).toBe(false)
  })
})

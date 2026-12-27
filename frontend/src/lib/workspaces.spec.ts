import { describe, expect, it } from 'bun:test'
import {
  DB_NAV_SECTIONS,
  isNavItemVisible,
  isWorkspaceVisible,
  resolveWorkspace,
  STUDIO_NAV_SECTIONS,
  WORKSPACE_REGISTRY,
  WORKSPACES,
} from '@/lib/workspaces'
import { ROUTER_PATHS } from '@/router/router-paths'

describe('workspaces registry', () => {
  it('содержит все 5 пространств в каноническом порядке с уникальными префиксами и точками входа', () => {
    const ids = WORKSPACES.map((w) => w.id)
    const prefixes = WORKSPACES.map((w) => w.pathPrefix)
    const entries = WORKSPACES.map((w) => w.entryPath)

    expect(ids).toEqual(['db', 'prints', 'bar', 'wordle', 'studio'])
    expect(new Set(prefixes).size).toBe(prefixes.length)
    expect(new Set(entries).size).toBe(entries.length)
  })

  it('разводит 3D-мастерскую, Бар и Вордли в полноширинный режим без контекстного сайдбара', () => {
    expect(WORKSPACE_REGISTRY.db.sections.length).toBeGreaterThan(0)
    expect(WORKSPACE_REGISTRY.studio.sections.length).toBeGreaterThan(0)
    expect(WORKSPACE_REGISTRY.prints.sections).toEqual([])
    expect(WORKSPACE_REGISTRY.prints.contentWidth).toBe('wide')
    expect(WORKSPACE_REGISTRY.bar.sections).toEqual([])
    expect(WORKSPACE_REGISTRY.wordle.sections).toEqual([])
  })

  it('не смешивает 3D-мастерскую, Бар, Вордли и Студию в навигации Кладовки', () => {
    const dbPaths = DB_NAV_SECTIONS.flatMap((section) => section.items.map((item) => item.path))

    expect(dbPaths).not.toContain(ROUTER_PATHS.prints)
    expect(dbPaths).not.toContain(ROUTER_PATHS.bar)
    expect(dbPaths).not.toContain(ROUTER_PATHS.wordle)
    expect(dbPaths).not.toContain(ROUTER_PATHS.studio)
    expect(dbPaths).not.toContain(ROUTER_PATHS.studioRecords)
    expect(dbPaths).not.toContain(ROUTER_PATHS.home)
  })

  it('разделяет Студию на разделы контента и управления', () => {
    const studioPaths = STUDIO_NAV_SECTIONS.flatMap((section) =>
      section.items.map((item) => item.path),
    )

    expect(studioPaths).toEqual([
      ROUTER_PATHS.studioRecords,
      ROUTER_PATHS.studioSuggestions,
      ROUTER_PATHS.studioUsers,
      ROUTER_PATHS.studioMerge,
      ROUTER_PATHS.studioSteam,
      ROUTER_PATHS.studioArtifacts,
    ])
  })

  it('определяет активное пространство по пути', () => {
    expect(resolveWorkspace('/db/games').id).toBe('db')
    expect(resolveWorkspace('/db/users/abc/ratings').id).toBe('db')
    expect(resolveWorkspace('/prints').id).toBe('prints')
    expect(resolveWorkspace('/bar').id).toBe('bar')
    expect(resolveWorkspace('/wordle').id).toBe('wordle')
    expect(resolveWorkspace('/studio/records').id).toBe('studio')
    expect(resolveWorkspace('/studio/steam').id).toBe('studio')
    expect(resolveWorkspace('/studio/artifacts').id).toBe('studio')
  })

  it('скрывает Студию от гостей и обычных пользователей', () => {
    const guest = { isLoggedIn: false, isRealAdmin: false }
    const user = { isLoggedIn: true, isRealAdmin: false }
    const admin = { isLoggedIn: true, isRealAdmin: true }

    expect(isWorkspaceVisible(WORKSPACE_REGISTRY.studio, guest)).toBe(false)
    expect(isWorkspaceVisible(WORKSPACE_REGISTRY.studio, user)).toBe(false)
    expect(isWorkspaceVisible(WORKSPACE_REGISTRY.studio, admin)).toBe(true)

    const myRatings = DB_NAV_SECTIONS.flatMap((s) => s.items).find(
      (i) => i.path === ROUTER_PATHS.myRatings,
    )!
    expect(isNavItemVisible(myRatings, guest)).toBe(false)
    expect(isNavItemVisible(myRatings, user)).toBe(true)
    expect(isNavItemVisible(myRatings, admin)).toBe(false)
  })
})

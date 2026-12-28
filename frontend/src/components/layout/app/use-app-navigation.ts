import { computed } from 'vue'
import { useRoute } from 'vue-router'
import {
  isNavItemVisible,
  isWorkspaceVisible,
  resolveWorkspace,
  SITE_NAV_ITEMS,
  WORKSPACES,
  type NavItemEntry,
  type NavSectionEntry,
  type WorkspaceEntry,
} from '@/lib/workspaces'
import { useUser } from '@/stores/use-user'

export function useAppNavigation() {
  const route = useRoute()
  const userStore = useUser()

  const visibilityContext = computed(() => ({
    isLoggedIn: userStore.isLoggedIn,
    isRealAdmin: userStore.isRealAdmin,
  }))

  const activeWorkspace = computed<WorkspaceEntry>(() => resolveWorkspace(route.path))

  const workspaces = computed<WorkspaceEntry[]>(() =>
    WORKSPACES.filter((workspace) => isWorkspaceVisible(workspace, visibilityContext.value)),
  )

  const publicWorkspaces = computed<WorkspaceEntry[]>(() =>
    workspaces.value.filter((workspace) => !workspace.requiresAdmin),
  )

  const studioWorkspace = computed<WorkspaceEntry | null>(
    () => workspaces.value.find((workspace) => workspace.requiresAdmin) ?? null,
  )

  const siteItems = computed<NavItemEntry[]>(() =>
    SITE_NAV_ITEMS.filter((item) => isNavItemVisible(item, visibilityContext.value)),
  )

  const sidebarSections = computed<NavSectionEntry[]>(() =>
    activeWorkspace.value.sections
      .map((section) => ({
        ...section,
        items: section.items.filter((item) => isNavItemVisible(item, visibilityContext.value)),
      }))
      .filter((section) => section.items.length > 0),
  )

  const hasSidebar = computed(
    () => sidebarSections.value.length > 0 || Boolean(activeWorkspace.value.customSidebar),
  )

  /** Все доступные пользователю страницы в порядке пространств — для Command Palette. */
  const paletteCommands = computed<NavItemEntry[]>(() => {
    const workspaceItems = workspaces.value.flatMap((workspace): NavItemEntry[] => {
      if (workspace.sections.length === 0) {
        return [
          {
            name: workspace.label,
            icon: workspace.icon,
            path: workspace.entryPath,
            workspaceLabel: 'Разделы',
          },
        ]
      }

      return workspace.sections.flatMap((section) =>
        section.items.filter((item) => isNavItemVisible(item, visibilityContext.value)),
      )
    })

    const seen = new Set<string>()
    const result: NavItemEntry[] = []

    for (const item of [...workspaceItems, ...siteItems.value]) {
      if (seen.has(item.path)) continue
      seen.add(item.path)
      result.push(item)
    }

    return result
  })

  return {
    activeWorkspace,
    workspaces,
    publicWorkspaces,
    studioWorkspace,
    sidebarSections,
    hasSidebar,
    paletteCommands,
  }
}

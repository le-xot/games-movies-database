<script setup lang="ts">
import { ArrowLeft, Check, ChevronsUpDown, Menu, Search } from '@lucide/vue'
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import LoginForm from '@/components/form/LoginForm.vue'
import AppNavItem from '@/components/layout/app/AppNavItem.vue'
import { useAppNavigation } from '@/components/layout/app/use-app-navigation'
import { PALETTE_SHORTCUT_HINT } from '@/components/palette/constants/palette-constants'
import PrintsSidebarNav from '@/components/prints/PrintsSidebarNav.vue'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { prefetchMediaRecords } from '@/composables/media-prefetch'
import { WORKSPACE_REGISTRY } from '@/lib/workspaces'
import { prefetchRouteChunks } from '@/router/router'
import { ROUTER_PATHS } from '@/router/router-paths'
import { useCommandPalette } from '@/stores/use-command-palette'

const { activeWorkspace, publicWorkspaces, studioWorkspace, sidebarSections, hasSidebar } =
  useAppNavigation()
const { open: openPalette } = useCommandPalette()

const isSheetOpen = ref(false)
const isSwitcherOpen = ref(false)

function closeMobileNav() {
  isSheetOpen.value = false
}

function closeSwitcher() {
  isSwitcherOpen.value = false
}

function prefetchWorkspace(path: string) {
  prefetchRouteChunks(path)
  prefetchMediaRecords(path)
}
</script>

<template>
  <header class="border-border z-40 shrink-0 border-b bg-black">
    <div class="flex h-12 items-center justify-between gap-2 px-3 sm:px-4">
      <div class="flex min-w-0 items-center gap-1.5 sm:gap-2">
        <Sheet v-if="hasSidebar" v-model:open="isSheetOpen">
          <Button
            variant="ghost"
            size="icon"
            class="size-8 shrink-0 xl:hidden"
            :aria-label="`Меню раздела «${activeWorkspace.label}»`"
            @click="isSheetOpen = !isSheetOpen"
          >
            <Menu class="size-5" />
          </Button>

          <SheetContent side="left" class="flex w-[272px] flex-col bg-black p-4">
            <SheetHeader class="text-left">
              <SheetTitle class="flex items-center gap-2 text-base select-none">
                <component
                  :is="activeWorkspace.icon"
                  class="size-4 shrink-0"
                  :class="activeWorkspace.accentIconClass"
                />
                <span>{{ activeWorkspace.label }}</span>
              </SheetTitle>
            </SheetHeader>

            <div class="mt-6 flex flex-1 flex-col gap-4 overflow-y-auto">
              <div v-if="activeWorkspace.customSidebar === 'prints'" class="-mx-3">
                <PrintsSidebarNav @select="closeMobileNav" />
              </div>
              <template v-else>
                <div v-for="(section, i) in sidebarSections" :key="i" class="flex flex-col gap-1">
                  <p
                    v-if="section.label"
                    class="text-muted-foreground/70 px-2.5 pb-1 text-[0.6875rem] font-medium tracking-wider uppercase"
                  >
                    {{ section.label }}
                  </p>
                  <AppNavItem
                    v-for="item in section.items"
                    :key="item.path"
                    :item="item"
                    :accent-icon-class="activeWorkspace.accentIconClass"
                    @select="closeMobileNav"
                  />
                </div>
              </template>
            </div>
          </SheetContent>
        </Sheet>

        <Tooltip>
          <TooltipTrigger as-child>
            <RouterLink
              :to="ROUTER_PATHS.home"
              aria-label="На главную"
              class="flex shrink-0 items-center gap-2 rounded-md px-1.5 py-1 transition-colors hover:bg-white/[0.08]"
            >
              <img
                src="/images/lexot.webp"
                alt=""
                width="24"
                height="24"
                class="size-6 rounded-md object-cover ring-1 ring-white/15"
              />
              <span class="hidden text-sm font-semibold tracking-tight sm:inline">Лешот</span>
            </RouterLink>
          </TooltipTrigger>
          <TooltipContent side="bottom">На главную</TooltipContent>
        </Tooltip>

        <span class="text-muted-foreground/40 select-none" aria-hidden="true">/</span>

        <Popover v-model:open="isSwitcherOpen">
          <PopoverTrigger as-child>
            <Button
              variant="ghost"
              size="sm"
              data-testid="workspace-switcher"
              :aria-label="`Раздел: ${activeWorkspace.label}`"
              class="h-8 min-w-0 gap-1.5 px-2 text-sm font-medium hover:bg-white/[0.08] sm:gap-2 sm:px-2.5"
            >
              <component
                :is="activeWorkspace.icon"
                class="size-4 shrink-0"
                :class="activeWorkspace.accentIconClass"
              />
              <span class="truncate">{{ activeWorkspace.label }}</span>
              <ChevronsUpDown class="text-muted-foreground size-3.5 shrink-0" />
            </Button>
          </PopoverTrigger>

          <PopoverContent align="start" :side-offset="6" class="w-72 p-1.5">
            <nav aria-label="Разделы сайта" class="flex flex-col gap-0.5">
              <p
                class="text-muted-foreground/70 px-2.5 pt-1 pb-1 text-[0.6875rem] font-medium tracking-wider uppercase"
              >
                Разделы
              </p>
              <RouterLink
                v-for="workspace in publicWorkspaces"
                :key="workspace.id"
                :to="workspace.entryPath"
                :aria-current="activeWorkspace.id === workspace.id ? 'page' : undefined"
                class="flex items-start gap-2.5 rounded-md px-2.5 py-2 transition-colors"
                :class="
                  activeWorkspace.id === workspace.id
                    ? 'text-foreground bg-white/[0.08]'
                    : 'text-muted-foreground hover:text-foreground hover:bg-white/[0.06]'
                "
                @mouseenter="prefetchWorkspace(workspace.entryPath)"
                @focusin="prefetchWorkspace(workspace.entryPath)"
                @click="closeSwitcher"
              >
                <component
                  :is="workspace.icon"
                  class="mt-0.5 size-4 shrink-0"
                  :class="workspace.accentIconClass"
                />
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="text-foreground text-sm leading-tight font-medium">
                    {{ workspace.label }}
                  </span>
                  <span class="text-muted-foreground truncate text-xs">
                    {{ workspace.description }}
                  </span>
                </span>
                <Check
                  v-if="activeWorkspace.id === workspace.id"
                  class="text-foreground mt-0.5 size-4 shrink-0"
                />
              </RouterLink>
            </nav>
          </PopoverContent>
        </Popover>
      </div>

      <div class="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <Button
          variant="outline"
          size="sm"
          class="border-border text-muted-foreground hover:text-foreground hidden h-8 items-center gap-2 bg-white/[0.03] px-2.5 text-xs hover:bg-white/[0.08] md:inline-flex"
          data-testid="palette-trigger"
          @click="openPalette"
        >
          <Search class="size-3.5 shrink-0" />
          <span>Поиск</span>
          <kbd class="border-border rounded border bg-black/60 px-1.5 py-0.5 text-[0.625rem]">
            {{ PALETTE_SHORTCUT_HINT }}
          </kbd>
        </Button>

        <Button
          variant="ghost"
          size="icon"
          class="size-8 shrink-0 md:hidden"
          aria-label="Поиск"
          data-testid="palette-trigger-mobile"
          @click="openPalette"
        >
          <Search class="size-4" />
        </Button>

        <template v-if="studioWorkspace">
          <RouterLink
            v-if="activeWorkspace.id === 'studio'"
            :to="WORKSPACE_REGISTRY.db.entryPath"
            data-testid="studio-exit-link"
            class="border-border text-foreground inline-flex h-8 items-center gap-1.5 rounded-md border bg-white/[0.03] px-2.5 text-xs font-medium transition-colors hover:bg-white/[0.08]"
            @mouseenter="prefetchWorkspace(WORKSPACE_REGISTRY.db.entryPath)"
          >
            <ArrowLeft class="size-3.5 shrink-0" />
            <span class="hidden sm:inline">На сайт</span>
          </RouterLink>
          <RouterLink
            v-else
            :to="studioWorkspace.entryPath"
            data-testid="studio-link"
            class="border-border text-foreground inline-flex h-8 items-center gap-1.5 rounded-md border bg-white/[0.03] px-2.5 text-xs font-medium transition-colors hover:bg-white/[0.08]"
            @mouseenter="prefetchWorkspace(studioWorkspace.entryPath)"
            @focusin="prefetchWorkspace(studioWorkspace.entryPath)"
          >
            <component :is="studioWorkspace.icon" class="size-3.5 shrink-0" />
            <span class="hidden sm:inline">{{ studioWorkspace.label }}</span>
          </RouterLink>
        </template>

        <LoginForm />
      </div>
    </div>
  </header>
</template>

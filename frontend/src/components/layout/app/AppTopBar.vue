<script setup lang="ts">
import { Eye, Menu, Pencil, Search } from '@lucide/vue'
import { storeToRefs } from 'pinia'
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import { LoginForm } from '@/components/form'
import AppNavItem from '@/components/layout/app/AppNavItem.vue'
import { useAppNavigation } from '@/components/layout/app/use-app-navigation'
import { PALETTE_SHORTCUT_HINT } from '@/components/palette/constants/palette-constants'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { prefetchMediaRecords } from '@/pages/media/media-prefetch'
import { prefetchRouteChunks } from '@/router/router'
import { ROUTER_PATHS } from '@/router/router-paths'
import { useCommandPalette } from '@/stores/use-command-palette'
import { useUser } from '@/stores/use-user'

const {
  activeWorkspace,
  workspaces,
  publicWorkspaces,
  adminWorkspace,
  sidebarSections,
  hasSidebar,
} = useAppNavigation()
const { open: openPalette } = useCommandPalette()
const userStore = useUser()
const { isRealAdmin, editorEnabled } = storeToRefs(userStore)

const isSheetOpen = ref(false)

function closeMobileNav() {
  isSheetOpen.value = false
}

function prefetchWorkspace(path: string) {
  prefetchRouteChunks(path)
  prefetchMediaRecords(path)
}

function toggleEditorMode() {
  editorEnabled.value = !editorEnabled.value
}
</script>

<template>
  <header class="z-40 shrink-0 border-b border-border bg-black">
    <div class="flex h-14 items-center justify-between gap-2 px-3 sm:px-4">
      <div class="flex min-w-0 items-center gap-2">
        <Sheet v-if="hasSidebar" v-model:open="isSheetOpen">
          <Button
            variant="ghost"
            size="icon"
            class="size-9 shrink-0 xl:hidden"
            :aria-label="`Меню раздела «${activeWorkspace.label}»`"
            @click="isSheetOpen = !isSheetOpen"
          >
            <Menu class="size-5" />
          </Button>

          <SheetContent side="left" class="flex w-[272px] flex-col bg-black p-4">
            <SheetHeader class="text-left">
              <SheetTitle class="flex select-none items-center gap-2 text-base">
                <component
                  :is="activeWorkspace.icon"
                  class="size-4 shrink-0"
                  :class="activeWorkspace.accentIconClass"
                />
                <span>{{ activeWorkspace.label }}</span>
              </SheetTitle>
            </SheetHeader>

            <div class="mt-6 flex flex-1 flex-col gap-4 overflow-y-auto">
              <div v-for="(section, i) in sidebarSections" :key="i" class="flex flex-col gap-1">
                <p
                  v-if="section.label"
                  class="px-2.5 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground/70"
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
            </div>

            <div
              v-if="activeWorkspace.id === 'admin' && isRealAdmin"
              class="mt-4 border-t border-border pt-4"
            >
              <div class="flex items-center justify-between gap-3 px-1">
                <div class="flex flex-col">
                  <span class="text-sm font-medium">Режим редактора</span>
                  <span class="text-xs text-muted-foreground">Правка записей в Кладовке</span>
                </div>
                <Switch
                  :model-value="editorEnabled"
                  aria-label="Режим редактора"
                  @update:model-value="editorEnabled = $event"
                />
              </div>
            </div>
          </SheetContent>
        </Sheet>

        <TooltipProvider :delay-duration="200">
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
        </TooltipProvider>

        <Separator orientation="vertical" class="mx-1 hidden h-5 md:block" />

        <nav aria-label="Разделы сайта" class="hidden items-center gap-1 md:flex">
          <RouterLink
            v-for="workspace in publicWorkspaces"
            :key="workspace.id"
            :to="workspace.entryPath"
            :aria-current="activeWorkspace.id === workspace.id ? 'page' : undefined"
            class="inline-flex h-8 items-center gap-2 rounded-md px-2.5 text-sm font-medium transition-colors"
            :class="
              activeWorkspace.id === workspace.id
                ? workspace.accentActiveClass
                : 'text-muted-foreground hover:bg-white/[0.06] hover:text-foreground'
            "
            @mouseenter="prefetchWorkspace(workspace.entryPath)"
            @focusin="prefetchWorkspace(workspace.entryPath)"
          >
            <component
              :is="workspace.icon"
              class="size-4 shrink-0"
              :class="activeWorkspace.id === workspace.id ? workspace.accentIconClass : ''"
            />
            <span>{{ workspace.label }}</span>
          </RouterLink>

          <template v-if="adminWorkspace">
            <Separator orientation="vertical" class="mx-1 h-4" />
            <RouterLink
              :to="adminWorkspace.entryPath"
              :aria-current="activeWorkspace.id === adminWorkspace.id ? 'page' : undefined"
              class="inline-flex h-8 items-center gap-2 rounded-md px-2.5 text-sm font-medium transition-colors"
              :class="
                activeWorkspace.id === adminWorkspace.id
                  ? adminWorkspace.accentActiveClass
                  : 'text-muted-foreground hover:bg-rose-500/10 hover:text-rose-200'
              "
              @mouseenter="prefetchWorkspace(adminWorkspace.entryPath)"
              @focusin="prefetchWorkspace(adminWorkspace.entryPath)"
            >
              <component
                :is="adminWorkspace.icon"
                class="size-4 shrink-0"
                :class="
                  activeWorkspace.id === adminWorkspace.id
                    ? adminWorkspace.accentIconClass
                    : 'text-rose-400/70'
                "
              />
              <span>{{ adminWorkspace.label }}</span>
            </RouterLink>
          </template>
        </nav>
      </div>

      <div class="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <TooltipProvider v-if="isRealAdmin && activeWorkspace.id === 'db'" :delay-duration="150">
          <Tooltip>
            <TooltipTrigger as-child>
              <Button
                variant="outline"
                size="sm"
                data-testid="editor-mode-toggle"
                :aria-pressed="editorEnabled"
                class="h-8 gap-1.5 px-2.5 text-xs"
                :class="
                  editorEnabled
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/20 hover:text-emerald-100'
                    : 'border-border bg-transparent text-muted-foreground hover:bg-white/[0.06] hover:text-foreground'
                "
                @click="toggleEditorMode"
              >
                <Pencil v-if="editorEnabled" class="size-3.5 shrink-0 text-emerald-400" />
                <Eye v-else class="size-3.5 shrink-0" />
                <span class="hidden sm:inline">{{ editorEnabled ? 'Редактор' : 'Просмотр' }}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {{
                editorEnabled
                  ? 'Режим редактора включён — нажмите, чтобы смотреть как зритель'
                  : 'Режим просмотра — нажмите, чтобы включить правку записей'
              }}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>

        <Button
          variant="outline"
          size="sm"
          class="hidden h-8 items-center gap-2 border-border bg-white/[0.03] px-2.5 text-xs text-muted-foreground hover:bg-white/[0.08] hover:text-foreground md:inline-flex"
          data-testid="palette-trigger"
          @click="openPalette"
        >
          <Search class="size-3.5 shrink-0" />
          <span>Поиск</span>
          <kbd class="rounded border border-border bg-black/60 px-1.5 py-0.5 text-[10px]">
            {{ PALETTE_SHORTCUT_HINT }}
          </kbd>
        </Button>

        <Button
          variant="ghost"
          size="icon"
          class="size-9 shrink-0 md:hidden"
          aria-label="Поиск"
          data-testid="palette-trigger-mobile"
          @click="openPalette"
        >
          <Search class="size-4" />
        </Button>

        <LoginForm />
      </div>
    </div>

    <nav
      aria-label="Переключатель разделов"
      class="flex items-center gap-1 overflow-x-auto border-t border-border/70 px-2 py-1.5 md:hidden"
    >
      <RouterLink
        v-for="workspace in workspaces"
        :key="workspace.id"
        :to="workspace.entryPath"
        :aria-current="activeWorkspace.id === workspace.id ? 'page' : undefined"
        class="inline-flex h-8 flex-1 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors"
        :class="
          activeWorkspace.id === workspace.id
            ? workspace.accentActiveClass
            : 'text-muted-foreground hover:bg-white/[0.06] hover:text-foreground'
        "
        @mouseenter="prefetchWorkspace(workspace.entryPath)"
      >
        <component
          :is="workspace.icon"
          class="size-3.5 shrink-0"
          :class="activeWorkspace.id === workspace.id ? workspace.accentIconClass : ''"
        />
        <span>{{ workspace.label }}</span>
      </RouterLink>
    </nav>
  </header>
</template>

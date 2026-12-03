<script setup lang="ts">
import { PanelLeftClose, PanelLeftOpen, Pencil } from '@lucide/vue'
import { useStorage } from '@vueuse/core'
import { storeToRefs } from 'pinia'
import AppNavItem from '@/components/layout/app/AppNavItem.vue'
import { useAppNavigation } from '@/components/layout/app/use-app-navigation'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { STORAGE_KEYS } from '@/lib/storage-keys'
import { useUser } from '@/stores/use-user'

const { activeWorkspace, sidebarSections, hasSidebar } = useAppNavigation()
const { isRealAdmin, editorEnabled } = storeToRefs(useUser())
const collapsed = useStorage(STORAGE_KEYS.dbSidebarCollapsed, false)
</script>

<template>
  <aside
    v-if="hasSidebar"
    class="hidden shrink-0 flex-col border-r border-border bg-black transition-[width] duration-200 ease-out xl:flex"
    :class="collapsed ? 'w-16' : 'w-60'"
  >
    <div
      class="flex h-12 items-center gap-2 px-3"
      :class="collapsed ? 'justify-center' : 'justify-between'"
    >
      <div v-if="!collapsed" class="flex min-w-0 items-center gap-2 px-1.5">
        <component
          :is="activeWorkspace.icon"
          class="size-4 shrink-0"
          :class="activeWorkspace.accentIconClass"
        />
        <span class="truncate text-sm font-semibold">{{ activeWorkspace.label }}</span>
      </div>

      <TooltipProvider :delay-duration="100">
        <Tooltip>
          <TooltipTrigger as-child>
            <Button
              variant="ghost"
              size="icon"
              class="size-8 shrink-0 text-muted-foreground hover:text-foreground"
              :aria-label="collapsed ? 'Развернуть меню' : 'Свернуть меню'"
              @click="collapsed = !collapsed"
            >
              <PanelLeftOpen v-if="collapsed" class="size-4" />
              <PanelLeftClose v-else class="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">
            {{ collapsed ? 'Развернуть' : 'Свернуть' }}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </div>

    <Separator />

    <nav
      :aria-label="`Навигация: ${activeWorkspace.label}`"
      class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto py-3"
    >
      <template v-for="(section, i) in sidebarSections" :key="i">
        <div class="flex flex-col gap-0.5 px-3">
          <p
            v-if="section.label && !collapsed"
            class="px-2.5 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground/70"
          >
            {{ section.label }}
          </p>
          <AppNavItem
            v-for="item in section.items"
            :key="item.path"
            :item="item"
            :collapsed="collapsed"
            :accent-icon-class="activeWorkspace.accentIconClass"
          />
        </div>
        <Separator v-if="collapsed && i < sidebarSections.length - 1" class="mx-3 w-auto" />
      </template>
    </nav>

    <div v-if="activeWorkspace.id === 'admin' && isRealAdmin" class="border-t border-border p-3">
      <div
        v-if="!collapsed"
        class="flex items-center justify-between gap-3 rounded-lg border border-border/80 bg-white/[0.03] px-3 py-2.5"
      >
        <div class="min-w-0">
          <p class="truncate text-xs font-medium">Режим редактора</p>
          <p class="truncate text-[11px] text-muted-foreground">Правка в Кладовке</p>
        </div>
        <Switch
          :model-value="editorEnabled"
          aria-label="Режим редактора"
          @update:model-value="editorEnabled = $event"
        />
      </div>

      <TooltipProvider v-else :delay-duration="100">
        <Tooltip>
          <TooltipTrigger as-child>
            <Button
              variant="ghost"
              size="icon"
              class="w-full"
              :class="editorEnabled ? 'text-emerald-400' : 'text-muted-foreground'"
              aria-label="Переключить режим редактора"
              @click="editorEnabled = !editorEnabled"
            >
              <Pencil class="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">
            Режим редактора: {{ editorEnabled ? 'вкл' : 'выкл' }}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </div>
  </aside>
</template>

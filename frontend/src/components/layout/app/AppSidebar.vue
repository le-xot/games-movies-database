<script setup lang="ts">
import { PanelLeftClose, PanelLeftOpen } from '@lucide/vue'
import { useStorage } from '@vueuse/core'
import { ref, watch } from 'vue'
import AppNavItem from '@/components/layout/app/AppNavItem.vue'
import { useAppNavigation } from '@/components/layout/app/use-app-navigation'
import PrintsSidebarNav from '@/components/prints/PrintsSidebarNav.vue'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { STORAGE_KEYS } from '@/lib/storage-keys'
import type { NavSectionEntry } from '@/lib/workspaces'

const { activeWorkspace, sidebarSections, hasSidebar } = useAppNavigation()
const collapsed = useStorage(STORAGE_KEYS.dbSidebarCollapsed, false)

/**
 * Держим последние непустые секции на время скрытия сайдбара (Кладовка → Бар/Вордли),
 * чтобы панель плавно уезжала по ширине и прозрачности, а не пустела рывком на 0-м кадре.
 */
const renderedSections = ref<NavSectionEntry[]>(sidebarSections.value)
const renderedCustomSidebar = ref(activeWorkspace.value.customSidebar)
const renderedAccent = ref(activeWorkspace.value.accentIconClass)
const renderedLabel = ref(activeWorkspace.value.label)

watch(
  [sidebarSections, activeWorkspace],
  ([sections, workspace]) => {
    if (sections.length === 0 && !workspace.customSidebar) return
    renderedSections.value = sections
    renderedCustomSidebar.value = workspace.customSidebar
    renderedAccent.value = workspace.accentIconClass
    renderedLabel.value = workspace.label
  },
  { immediate: true },
)
</script>

<template>
  <aside
    :aria-hidden="!hasSidebar || undefined"
    :inert="!hasSidebar || undefined"
    class="hidden shrink-0 flex-col overflow-hidden bg-black transition-[width,opacity] duration-200 ease-out xl:flex"
    :class="
      !hasSidebar
        ? 'pointer-events-none w-0 border-r-0 opacity-0'
        : collapsed
          ? 'border-border w-16 border-r opacity-100'
          : 'border-border w-60 border-r opacity-100'
    "
  >
    <div
      class="flex min-h-0 flex-1 flex-col"
      :class="hasSidebar ? 'w-full' : collapsed ? 'w-16' : 'w-60'"
    >
      <nav
        :aria-label="`Навигация: ${renderedLabel}`"
        class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto py-3"
      >
        <PrintsSidebarNav v-if="renderedCustomSidebar === 'prints'" :collapsed="collapsed" />
        <template v-else>
          <template v-for="(section, i) in renderedSections" :key="i">
            <div class="flex flex-col gap-0.5 px-3">
              <p
                v-if="section.label && !collapsed"
                class="text-muted-foreground/85 truncate px-2.5 pb-1 text-[0.6875rem] font-medium tracking-wider uppercase"
              >
                {{ section.label }}
              </p>
              <AppNavItem
                v-for="item in section.items"
                :key="item.path"
                :item="item"
                :collapsed="collapsed"
                :accent-icon-class="renderedAccent"
              />
            </div>
            <Separator v-if="collapsed && i < renderedSections.length - 1" class="mx-3 w-auto" />
          </template>
        </template>
      </nav>

      <div class="border-border border-t p-3">
        <Tooltip :disabled="!collapsed" :delay-duration="100">
          <TooltipTrigger as-child>
            <Button
              variant="ghost"
              size="sm"
              class="text-muted-foreground hover:text-foreground h-8 w-full text-xs hover:bg-white/[0.06]"
              :class="collapsed ? 'justify-center px-0' : 'justify-start gap-2 px-2.5'"
              :aria-label="collapsed ? 'Развернуть меню' : 'Свернуть меню'"
              @click="collapsed = !collapsed"
            >
              <PanelLeftOpen v-if="collapsed" class="size-4 shrink-0" />
              <PanelLeftClose v-else class="size-4 shrink-0" />
              <span v-if="!collapsed" class="truncate">Свернуть</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">Развернуть</TooltipContent>
        </Tooltip>
      </div>
    </div>
  </aside>
</template>

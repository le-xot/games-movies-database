<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { prefetchMediaRecords } from '@/pages/media/media-prefetch'
import { prefetchRouteChunks } from '@/router/router'
import type { NavItemEntry } from '@/lib/workspaces'

const props = defineProps<{
  item: NavItemEntry
  collapsed?: boolean
  accentIconClass?: string
}>()

defineEmits<{ select: [name: string] }>()

const route = useRoute()

const isActive = computed(() => {
  if (route.path === props.item.path) return true
  if (!props.item.activeRouteNames?.length || typeof route.name !== 'string') return false
  return props.item.activeRouteNames.includes(route.name)
})

function prefetch(path: string) {
  prefetchRouteChunks(path)
  prefetchMediaRecords(path)
}
</script>

<template>
  <TooltipProvider :delay-duration="100">
    <Tooltip :disabled="!collapsed">
      <TooltipTrigger as-child>
        <RouterLink
          :to="item.path"
          class="block"
          :aria-current="isActive ? 'page' : undefined"
          @mouseenter="prefetch(props.item.path)"
          @focusin="prefetch(props.item.path)"
        >
          <Button
            variant="ghost"
            class="h-9 w-full font-normal transition-colors"
            :class="[
              collapsed ? 'justify-center px-0' : 'justify-start gap-2.5 px-2.5',
              isActive
                ? 'bg-white/12 font-medium text-foreground hover:bg-white/15 hover:text-foreground'
                : 'text-muted-foreground hover:bg-white/[0.06] hover:text-foreground',
            ]"
            @click="$emit('select', item.name)"
          >
            <component
              :is="item.icon"
              class="size-4 shrink-0 transition-colors"
              :class="isActive ? accentIconClass : ''"
            />
            <span v-if="!collapsed" class="truncate">{{ item.name }}</span>
          </Button>
        </RouterLink>
      </TooltipTrigger>
      <TooltipContent side="right">{{ item.name }}</TooltipContent>
    </Tooltip>
  </TooltipProvider>
</template>

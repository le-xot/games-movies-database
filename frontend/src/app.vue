<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import { useCommandPaletteHotkey } from '@/components/palette/composables/use-command-palette-hotkey'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useLazyMount } from '@/composables/use-lazy-mount'
import { useWebSocket } from '@/composables/use-websocket'
import { useCommandPalette } from '@/stores/use-command-palette'

const CommandPalette = defineAsyncComponent(() => import('@/components/palette/CommandPalette.vue'))

useWebSocket()
useCommandPaletteHotkey()

const palette = useCommandPalette()
const paletteMounted = useLazyMount(() => palette.isOpen)
</script>

<template>
  <TooltipProvider :delay-duration="200">
    <div class="h-screen flex flex-col">
      <Toaster />
      <RouterView />
      <CommandPalette v-if="paletteMounted" />
    </div>
  </TooltipProvider>
</template>

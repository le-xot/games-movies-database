<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import { useCommandPaletteHotkey } from '@/components/palette/composables/use-command-palette-hotkey'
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
  <div class="h-screen flex flex-col">
    <RouterView />
    <CommandPalette v-if="paletteMounted" />
  </div>
</template>

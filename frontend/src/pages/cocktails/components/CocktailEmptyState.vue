<script setup lang="ts">
import { Martini } from '@lucide/vue'
import type { Component } from 'vue'

defineProps<{
  title: string
  description?: string
  icon?: Component
  accent?: boolean
}>()
</script>

<template>
  <div
    class="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] px-6 py-14 text-center sm:py-16"
  >
    <div
      class="flex size-11 items-center justify-center rounded-full border border-white/10 bg-white/[0.04]"
      :class="accent ? 'text-amber-400' : 'text-muted-foreground'"
    >
      <component :is="icon ?? Martini" class="size-5" aria-hidden="true" />
    </div>
    <div class="flex flex-col gap-1">
      <p class="text-foreground text-sm font-medium">{{ title }}</p>
      <p v-if="description" class="text-muted-foreground max-w-sm text-xs leading-relaxed">
        {{ description }}
      </p>
    </div>
    <div v-if="$slots.default" class="mt-1 flex flex-wrap items-center justify-center gap-2">
      <slot />
    </div>
  </div>
</template>

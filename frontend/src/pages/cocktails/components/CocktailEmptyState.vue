<script setup lang="ts">
import { Martini } from '@lucide/vue'
import type { Component } from 'vue'

defineProps<{
  title: string
  description?: string
  icon?: Component
}>()
</script>

<template>
  <div
    class="flex flex-col items-center gap-3 rounded-xl border border-dashed border-white/10 px-6 py-12 text-center"
  >
    <component :is="icon ?? Martini" class="text-muted-foreground size-8" />
    <p class="text-base font-medium">{{ title }}</p>
    <p v-if="description" class="text-muted-foreground max-w-sm text-sm">{{ description }}</p>
    <slot />
  </div>
</template>

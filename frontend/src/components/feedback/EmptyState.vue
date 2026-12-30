<script setup lang="ts">
import type { Component } from 'vue'

defineProps<{
  icon: Component
  title: string
  description?: string
  iconClass?: string
}>()
</script>

<template>
  <div
    class="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] px-6 py-16 text-center"
  >
    <div
      class="flex size-11 items-center justify-center rounded-full border border-white/10 bg-white/[0.04]"
      :class="iconClass ?? 'text-muted-foreground'"
    >
      <component :is="icon" class="size-5" aria-hidden="true" />
    </div>
    <div class="flex max-w-md flex-col gap-1">
      <p class="text-foreground text-sm font-medium">{{ title }}</p>
      <p v-if="description" class="text-muted-foreground text-xs leading-relaxed">
        {{ description }}
      </p>
    </div>
    <div
      v-if="$slots.default"
      class="mt-1 flex flex-wrap items-center justify-center gap-2 empty:hidden"
    >
      <slot />
    </div>
  </div>
</template>

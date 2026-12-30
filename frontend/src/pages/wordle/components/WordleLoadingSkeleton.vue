<script setup lang="ts">
import { Skeleton } from '@/components/ui/skeleton'

withDefaults(
  defineProps<{
    miniApp?: boolean
  }>(),
  { miniApp: false },
)
</script>

<template>
  <div
    class="flex flex-col overflow-hidden"
    :class="miniApp ? 'min-h-0 flex-1' : 'h-[calc(100dvh-3rem-1px)]'"
    aria-busy="true"
    aria-label="Загрузка Вордли"
  >
    <div
      class="flex h-11 shrink-0 items-center justify-between border-b border-white/[0.08]"
      :class="miniApp ? 'px-1' : 'px-3 sm:px-5'"
    >
      <div class="flex items-center gap-4">
        <Skeleton class="h-4 w-20" />
        <Skeleton class="h-4 w-24" />
      </div>
      <div class="flex items-center gap-2">
        <Skeleton class="size-8 rounded-md" />
      </div>
    </div>

    <div class="flex flex-1 flex-col items-center justify-center gap-6 px-3 py-4">
      <div class="grid grid-cols-5 gap-1.5">
        <Skeleton v-for="cell in 30" :key="cell" class="size-11 rounded sm:size-14" />
      </div>
    </div>
  </div>
</template>

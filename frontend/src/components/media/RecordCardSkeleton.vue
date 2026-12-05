<script setup lang="ts">
import { Card } from '@/components/ui/card'

/**
 * Скелетон карточки записи для первичной загрузки и «догрузки». Одна разметка
 * вместо двух копий в `DataCards`.
 */
withDefaults(
  defineProps<{
    withBadges?: boolean
    layout?: 'vertical' | 'horizontal'
  }>(),
  { withBadges: false, layout: 'vertical' },
)
</script>

<template>
  <Card class="h-full overflow-hidden border-white/[0.08] bg-white/[0.025] shadow-none">
    <div class="flex h-full" :class="layout === 'horizontal' ? 'flex-row' : 'flex-col'">
      <div
        class="aspect-[2/3] shrink-0 animate-pulse bg-zinc-800/80"
        :class="layout === 'horizontal' ? 'w-[116px]' : 'w-full'"
      />
      <div class="flex min-w-0 flex-1 flex-col gap-3 p-3">
        <div class="flex flex-col gap-1.5">
          <div class="h-4 w-4/5 animate-pulse rounded bg-zinc-800" />
          <div class="h-4 w-1/2 animate-pulse rounded bg-zinc-800" />
        </div>

        <div
          v-if="withBadges"
          class="mt-auto flex flex-col gap-2 border-t border-white/[0.07] pt-2.5"
        >
          <div class="flex items-center justify-between gap-2">
            <div class="h-4 w-16 animate-pulse rounded bg-zinc-800" />
            <div class="h-5 w-24 animate-pulse rounded-md bg-zinc-800" />
          </div>
          <div class="flex items-center justify-between gap-2">
            <div class="h-4 w-16 animate-pulse rounded bg-zinc-800" />
            <div class="h-5 w-20 animate-pulse rounded-md bg-zinc-800" />
          </div>
          <div class="h-8 w-full animate-pulse rounded-lg bg-zinc-800/70" />
        </div>
      </div>
    </div>
  </Card>
</template>

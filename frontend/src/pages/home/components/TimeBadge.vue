<script setup lang="ts">
import {
  Clock,
  Clock1,
  Clock10,
  Clock11,
  Clock12,
  Clock2,
  Clock3,
  Clock4,
  Clock5,
  Clock6,
  Clock7,
  Clock8,
  Clock9,
} from '@lucide/vue'
import { useIntervalFn, useNow } from '@vueuse/core'
import { computed, type Component } from 'vue'
import { getHourInTimeZone, UFA_TIME_ZONE } from '@/utils/time'

const clockIcons: Record<number, Component> = {
  0: Clock12,
  1: Clock1,
  2: Clock2,
  3: Clock3,
  4: Clock4,
  5: Clock5,
  6: Clock6,
  7: Clock7,
  8: Clock8,
  9: Clock9,
  10: Clock10,
  11: Clock11,
  12: Clock12,
}

const now = useNow({ scheduler: (cb) => useIntervalFn(cb, 1000) })
const time = computed(() =>
  now.value.toLocaleTimeString('ru-RU', {
    timeZone: UFA_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }),
)
const icon = computed(() => {
  const hour = getHourInTimeZone(now.value) % 12
  return clockIcons[hour] ?? Clock
})
</script>

<template>
  <time
    aria-label="Время в Уфе"
    title="Время в Уфе (UTC+5)"
    class="absolute top-3 right-3 flex items-center gap-2 rounded-lg border border-white/15 bg-zinc-950/70 px-3.5 py-2 text-base font-semibold text-white backdrop-blur-md"
  >
    <component :is="icon" class="size-5 shrink-0" aria-hidden="true" />
    <span class="whitespace-nowrap tabular-nums">{{ time }}</span>
  </time>
</template>

<script setup lang="ts">
import { Cloud, Droplets, Eye, Gauge, Sunrise, Sunset, Thermometer, Wind, X } from '@lucide/vue'
import { onClickOutside, useEventListener } from '@vueuse/core'
import { computed, ref } from 'vue'
import { useWeather } from '@/pages/home/composables/use-weather'

const {
  city,
  temp,
  description,
  feelsLike,
  humidity,
  windSpeed,
  pressure,
  visibility,
  clouds,
  sunrise,
  sunset,
  icon,
  loading,
} = useWeather()

const emit = defineEmits<{
  expand: []
  collapse: []
}>()

const expanded = ref(false)
const rootRef = ref<HTMLElement | null>(null)

function formatTemp(value: number | null): string {
  if (value === null) return ''
  return `${value < 0 ? `−${Math.abs(value)}` : value}°C`
}

const formattedTemp = computed(() => formatTemp(temp.value))
const formattedFeelsLike = computed(() => formatTemp(feelsLike.value))

function open() {
  if (expanded.value) return
  expanded.value = true
  emit('expand')
}

function close() {
  if (!expanded.value) return
  expanded.value = false
  emit('collapse')
}

onClickOutside(rootRef, close)

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (event.key === 'Escape' && expanded.value) {
    close()
  }
})
</script>

<template>
  <template v-if="!loading && city && temp !== null">
    <div
      v-if="expanded"
      ref="rootRef"
      data-testid="weather-badge"
      role="dialog"
      :aria-label="`Погода: ${city}`"
      class="absolute inset-3 z-10 flex flex-col items-center justify-center rounded-xl border border-white/15 bg-zinc-950/85 p-4 text-white backdrop-blur-md"
    >
      <button
        type="button"
        aria-label="Закрыть погоду"
        class="absolute top-2 right-2 flex size-10 cursor-pointer items-center justify-center rounded-lg text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        @click.stop="close"
      >
        <X class="size-5" aria-hidden="true" />
      </button>

      <component :is="icon" class="hidden size-10 shrink-0 md:block" aria-hidden="true" />
      <span class="text-base font-semibold md:text-xl">{{ city }}</span>
      <span class="text-2xl font-bold tabular-nums md:text-4xl">{{ formattedTemp }}</span>
      <span class="text-sm capitalize text-white/90 md:text-base">{{ description }}</span>

      <div class="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 px-1 text-xs sm:text-sm md:gap-x-5">
        <div class="flex items-center gap-1.5">
          <Thermometer class="size-4 shrink-0 text-white/80" aria-hidden="true" />
          <span class="tabular-nums">Ощущ. {{ formattedFeelsLike }}</span>
        </div>
        <div class="flex items-center gap-1.5">
          <Droplets class="size-4 shrink-0 text-white/80" aria-hidden="true" />
          <span class="tabular-nums">Влажн. {{ humidity }}%</span>
        </div>
        <div class="flex items-center gap-1.5">
          <Wind class="size-4 shrink-0 text-white/80" aria-hidden="true" />
          <span class="tabular-nums">Ветер {{ windSpeed }} м/с</span>
        </div>
        <div class="flex items-center gap-1.5">
          <Gauge class="size-4 shrink-0 text-white/80" aria-hidden="true" />
          <span class="tabular-nums">{{ pressure }} мм</span>
        </div>
        <div class="flex items-center gap-1.5">
          <Eye class="size-4 shrink-0 text-white/80" aria-hidden="true" />
          <span class="tabular-nums">Видим. {{ visibility }} км</span>
        </div>
        <div class="flex items-center gap-1.5">
          <Cloud class="size-4 shrink-0 text-white/80" aria-hidden="true" />
          <span class="tabular-nums">Облачн. {{ clouds }}%</span>
        </div>
        <div class="flex items-center gap-1.5">
          <Sunrise class="size-4 shrink-0 text-white/80" aria-hidden="true" />
          <span class="tabular-nums">Восход {{ sunrise }}</span>
        </div>
        <div class="flex items-center gap-1.5">
          <Sunset class="size-4 shrink-0 text-white/80" aria-hidden="true" />
          <span class="tabular-nums">Закат {{ sunset }}</span>
        </div>
      </div>
    </div>

    <button
      v-else
      type="button"
      data-testid="weather-badge"
      :aria-expanded="false"
      :aria-label="`Подробнее о погоде: ${city}, ${formattedTemp}`"
      class="absolute top-3 left-3 flex cursor-pointer items-center gap-2 rounded-lg border border-white/15 bg-zinc-950/70 px-3.5 py-2 text-base font-semibold text-white backdrop-blur-md transition-colors hover:border-white/30 hover:bg-zinc-950/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
      @click="open"
    >
      <component :is="icon" class="size-5 shrink-0" aria-hidden="true" />
      <span class="tabular-nums">{{ city }}, {{ formattedTemp }}</span>
    </button>
  </template>
</template>

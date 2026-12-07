<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import TimeBadge from '@/pages/home/components/TimeBadge.vue'
import WeatherBadge from '@/pages/home/components/WeatherBadge.vue'
import { HOME_GRID_ITEMS } from '@/pages/home/constants/home-items'
import { prefetchMediaRecords } from '@/pages/media/media-prefetch'
import { prefetchRouteChunks } from '@/router/router'
import { isImageReady } from '@/utils/image'

const weatherExpanded = ref(false)
const heroLoaded = ref(false)
const heroError = ref(false)
const heroImage = ref<HTMLImageElement | null>(null)

onMounted(() => {
  if (isImageReady(heroImage.value)) {
    heroLoaded.value = true
  }
})

function prefetch(path: string, external?: boolean) {
  if (external) return
  prefetchRouteChunks(path)
  prefetchMediaRecords(path)
}
</script>

<template>
  <main
    class="flex min-h-screen w-full items-start justify-center p-4 sm:p-6 md:items-center md:p-8"
  >
    <div class="w-full max-w-5xl">
      <h1 class="sr-only">Лешот</h1>
      <div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
        <div
          class="relative col-span-1 overflow-hidden rounded-xl border border-white/15 sm:col-span-2 sm:row-span-2"
        >
          <!-- Заглушка на время загрузки баннера: без неё видно alt и пустую ячейку. -->
          <div class="absolute inset-0 bg-gradient-to-br from-zinc-800 to-zinc-900" />
          <img
            v-if="!heroError"
            ref="heroImage"
            data-hero
            class="relative aspect-square w-full object-cover transition-opacity duration-300 ease-out lg:aspect-auto lg:h-full motion-reduce:transition-none"
            :class="heroLoaded ? 'opacity-100' : 'opacity-0'"
            src="/images/lexot.webp"
            width="666"
            height="666"
            alt="Лешот"
            @load="heroLoaded = true"
            @error="heroError = true"
          />
          <TimeBadge v-show="!weatherExpanded" />
          <WeatherBadge @expand="weatherExpanded = true" @collapse="weatherExpanded = false" />
        </div>

        <component
          :is="item.external ? 'a' : RouterLink"
          v-for="item in HOME_GRID_ITEMS"
          :key="item.title"
          v-bind="
            item.external
              ? { href: item.path, target: '_blank', rel: 'noopener noreferrer' }
              : { to: item.path }
          "
          class="group relative flex min-h-[156px] cursor-pointer select-none flex-col gap-4 overflow-hidden rounded-xl border-2 border-white/20 p-4 text-white transition-transform duration-150 after:pointer-events-none after:absolute after:inset-0 after:bg-white/0 after:transition-colors after:duration-150 hover:-translate-y-0.5 hover:border-white/45 hover:after:bg-white/[0.08] active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
          :style="{ backgroundColor: item.color }"
          @mouseenter="prefetch(item.path, item.external)"
          @focusin="prefetch(item.path, item.external)"
        >
          <div class="relative flex items-center gap-2.5">
            <component :is="item.icon" class="size-7 shrink-0 xl:size-8" aria-hidden="true" />
            <h2 class="text-2xl font-bold tracking-tight xl:text-3xl">
              {{ item.title }}
            </h2>
          </div>
          <p class="relative text-xl font-bold leading-snug text-white/95">
            {{ item.description }}
          </p>
        </component>
      </div>
    </div>
  </main>
</template>

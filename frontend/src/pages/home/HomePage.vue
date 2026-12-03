<script setup lang="ts">
import { ArrowUpRight } from '@lucide/vue'
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import TimeBadge from '@/pages/home/components/TimeBadge.vue'
import WeatherBadge from '@/pages/home/components/WeatherBadge.vue'
import { HOME_APP_ITEMS, HOME_SOCIAL_ITEMS } from '@/pages/home/constants/home-items'

const weatherExpanded = ref(false)
const heroLoaded = ref(false)
</script>

<template>
  <div class="flex min-h-screen items-start justify-center p-6 sm:p-8 md:items-center">
    <div class="flex w-full max-w-5xl flex-col gap-4">
      <div class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        <div class="relative col-span-1 md:col-span-2 md:row-span-2">
          <!-- Заглушка на время загрузки баннера: без неё видно alt и пустую ячейку. -->
          <div class="absolute inset-0 rounded-xl bg-gradient-to-br from-zinc-800 to-zinc-900" />
          <img
            data-hero
            class="relative aspect-square w-full rounded-xl object-contain transition-opacity duration-300 ease-out md:aspect-auto md:h-full md:object-cover"
            :class="heroLoaded ? 'opacity-100' : 'opacity-0'"
            src="/images/lexot.webp"
            width="666"
            height="666"
            alt="Лешот"
            @load="heroLoaded = true"
            @error="heroLoaded = true"
          />
          <TimeBadge v-show="!weatherExpanded" />
          <WeatherBadge @expand="weatherExpanded = true" @collapse="weatherExpanded = false" />
        </div>

        <RouterLink
          v-for="item in HOME_APP_ITEMS"
          :key="item.title"
          :to="item.path"
          class="group flex cursor-pointer select-none flex-col gap-3 rounded-xl border-2 border-[#fafafa33] p-4 text-white transition-transform duration-150 hover:-translate-y-0.5"
          :style="{ backgroundColor: item.color }"
        >
          <div class="flex items-center gap-2.5">
            <component :is="item.icon" size="28" class="shrink-0" />
            <h3 class="text-2xl font-bold tracking-tight">
              {{ item.title }}
            </h3>
          </div>
          <p class="text-base font-medium leading-snug text-gray-100/90">
            {{ item.description }}
          </p>
        </RouterLink>
      </div>

      <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <a
          v-for="item in HOME_SOCIAL_ITEMS"
          :key="item.title"
          :href="item.path"
          target="_blank"
          rel="noreferrer noopener"
          class="group flex cursor-pointer select-none flex-col justify-between gap-2 rounded-xl border border-[#fafafa26] p-3.5 text-white transition-transform duration-150 hover:-translate-y-0.5"
          :style="{ backgroundColor: item.color }"
        >
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <component :is="item.icon" size="20" class="shrink-0" />
              <span class="text-sm font-bold">{{ item.title }}</span>
            </div>
            <ArrowUpRight
              class="size-3.5 shrink-0 opacity-60 transition-opacity group-hover:opacity-100"
            />
          </div>
          <p class="text-xs leading-snug text-gray-100/85">
            {{ item.description }}
          </p>
        </a>
      </div>
    </div>
  </div>
</template>

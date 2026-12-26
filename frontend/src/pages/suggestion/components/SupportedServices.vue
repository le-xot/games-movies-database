<script setup lang="ts">
const services = [
  { name: 'Kinopoisk', icon: '/icons/services/kinopoisk.svg', url: 'https://www.kinopoisk.ru/' },
  { name: 'IMDb', icon: '/icons/services/imdb.svg', url: 'https://www.imdb.com/' },
  { name: 'Shikimori', icon: '/icons/services/shikimori.svg', url: 'https://shikimori.one/' },
  { name: 'Steam', icon: '/icons/services/steam.svg', url: 'https://store.steampowered.com/' },
  { name: 'IGDb', icon: '/icons/services/igdb.svg', url: 'https://www.igdb.com/' },
  { name: 'KinoHub', icon: '/icons/services/kinohub.png', url: 'https://kinobox.in/' },
]
</script>

<template>
  <div class="mt-4 mb-2 grid w-full grid-cols-[repeat(auto-fit,minmax(142px,1fr))] gap-2.5">
    <a
      v-for="service in services"
      :key="service.name"
      class="focus-visible:ring-ring flex cursor-pointer items-center gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.04] px-2.5 py-2 no-underline shadow-sm transition-colors duration-200 hover:border-white/[0.14] hover:bg-white/[0.07] focus-visible:ring-2 focus-visible:outline-none"
      :href="service.url"
      target="_blank"
      rel="noopener noreferrer"
    >
      <img :src="service.icon" :alt="service.name" class="size-10 shrink-0 rounded-full" />
      <span class="text-secondary-foreground truncate text-left text-sm font-medium">
        {{ service.name }}
      </span>
    </a>
  </div>
</template>

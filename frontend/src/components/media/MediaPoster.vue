<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue'
import { getImageUrl, isImageReady } from '@/utils/image'

const props = defineProps<{
  url?: string | null
  label?: string
}>()

const isLoaded = ref(false)
const hasError = ref(false)
/**
 * Постер уже был в кэше браузера. Такой не нужно проявлять: фейд из серой заглушки
 * на каждом ремоунте карточки (переход между категориями, скролл виртуализированной
 * сетки) выглядит как мигание.
 */
const skipFade = ref(false)
const image = ref<HTMLImageElement | null>(null)

/**
 * Уже загруженный постер ждать не нужно: браузер держит его в кэше и умеет отдать
 * в первом же кадре, не дожидаясь события `load`.
 */
function revealIfCached() {
  if (!isImageReady(image.value)) return
  skipFade.value = true
  isLoaded.value = true
}

watch(
  () => props.url,
  async () => {
    isLoaded.value = false
    hasError.value = false
    skipFade.value = false
    await nextTick()
    revealIfCached()
  },
)

onMounted(revealIfCached)

function handleImageLoad() {
  isLoaded.value = true
}

function handleImageError() {
  hasError.value = true
}
</script>

<template>
  <div class="relative flex-shrink-0 overflow-hidden bg-gradient-to-br from-zinc-700 to-zinc-800">
    <img
      v-if="url && !hasError"
      ref="image"
      :src="getImageUrl(url)"
      loading="lazy"
      decoding="async"
      class="h-full w-full object-cover"
      :class="[
        skipFade ? '' : 'transition-opacity duration-300 ease-out',
        isLoaded ? 'opacity-100' : 'opacity-0',
      ]"
      alt=""
      @load="handleImageLoad"
      @error="handleImageError"
    />
    <div v-else aria-hidden="true" class="absolute inset-0 flex items-center justify-center p-2">
      <span class="text-center font-bold text-white opacity-60">{{ label }}</span>
    </div>
    <slot />
  </div>
</template>

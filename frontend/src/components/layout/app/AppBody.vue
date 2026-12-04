<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useAppNavigation } from '@/components/layout/app/use-app-navigation'
import { Toaster } from '@/components/ui/sonner'
import { provideScrollContainer } from '@/composables/use-scroll-container'

const route = useRoute()
const { activeWorkspace } = useAppNavigation()
const bodyRef = ref<HTMLElement | null>(null)

provideScrollContainer(bodyRef)

const contentWidthClass = computed(() => {
  if (activeWorkspace.value.contentWidth === 'game') {
    return 'max-w-6xl px-4 py-3 sm:px-6 sm:py-4'
  }
  if (activeWorkspace.value.contentWidth === 'focused') {
    return 'max-w-6xl p-4 sm:p-6'
  }
  return 'max-w-[1440px] p-4 sm:p-6'
})

// Контейнер скроллится не окном, поэтому scrollBehavior роутера его не трогает.
watch(
  () => route.fullPath,
  () => bodyRef.value?.scrollTo({ top: 0 }),
  { flush: 'post' },
)
</script>

<template>
  <main ref="bodyRef" class="app-body">
    <div class="app-body-content relative" :class="contentWidthClass">
      <Toaster />
      <RouterView v-slot="{ Component, route: currentRoute }">
        <Transition name="page" mode="out-in">
          <!-- pageKey держит один компонент при переключении жанров внутри MediaPage. -->
          <component :is="Component" :key="currentRoute.meta.pageKey ?? currentRoute.path" />
        </Transition>
      </RouterView>
    </div>
  </main>
</template>

<style>
/* Плавная смена страниц: старая исчезает сразу, новая проявляется. */
.page-enter-active {
  transition: opacity 140ms ease;
}

.page-enter-from {
  opacity: 0;
}

.page-leave-active {
  transition: none;
}

@media (prefers-reduced-motion: reduce) {
  .page-enter-active,
  .page-leave-active {
    transition: none;
  }
}
</style>

<style scoped>
.app-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  scrollbar-width: auto;
  scrollbar-color: oklch(0.4 0 0) transparent;
}

.app-body-content {
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin: 0 auto;
  width: 100%;
  transition: max-width 200ms ease-out;
}
</style>

<script setup lang="ts">
import { RotateCcw, SearchX } from '@lucide/vue'
import { useVirtualizer } from '@tanstack/vue-virtual'
import { useEventListener, useMediaQuery, useResizeObserver } from '@vueuse/core'
import { computed, nextTick, onMounted, ref, watch, type ComponentPublicInstance } from 'vue'
import MediaCard from '@/components/media/MediaCard.vue'
import RecordCardSkeleton from '@/components/media/RecordCardSkeleton.vue'
import { Button } from '@/components/ui/button'
import { useScrollContainer } from '@/composables/use-scroll-container'
import type { MediaCardItem } from '@/components/media/media-card.types'

const props = defineProps<{
  items: MediaCardItem[]
  isLoading: boolean
  isLoadingNext: boolean
  hasNextPage: boolean
  hasEpisodeColumn: boolean
  /** Скрыть «пусто», когда ошибку показывает страница. */
  suppressEmptyState?: boolean
  /** Показывать кнопку сброса в пустом состоянии. */
  hasActiveFilters?: boolean
}>()

const emit = defineEmits<{
  loadMore: []
  resetFilters: []
}>()

const GRID_COLUMN_CLASSES: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
}

/** Оценка высоты строки для виртуализатора (с учётом вертикального отступа pb-5). */
const SINGLE_COLUMN_ROW_HEIGHT = 204
const MULTI_COLUMN_ROW_HEIGHT = 532
/** Порог «долистал почти до конца» для автоподгрузки, px. */
const LOAD_MORE_THRESHOLD_PX = 600

// Скелетон показываем сразу: страница появляется вместе с ним, пустой области не видно.
const showSkeleton = computed(() => props.isLoading && props.items.length === 0)

const isSm = useMediaQuery('(min-width: 640px)')
const isMd = useMediaQuery('(min-width: 768px)')
const isLg = useMediaQuery('(min-width: 1024px)')
const isXl = useMediaQuery('(min-width: 1280px)')

const containerRef = ref<HTMLElement | null>(null)
const containerWidth = ref(0)

function updateContainerWidth() {
  if (!containerRef.value) return
  containerWidth.value = containerRef.value.getBoundingClientRect().width
}

const columns = computed(() => {
  const width = containerWidth.value
  if (width > 0) {
    if (width >= 1240) return 5
    if (width >= 960) return 4
    if (width >= 700) return 3
    if (width >= 480) return 2
    return 1
  }
  if (isXl.value) return 5
  if (isLg.value) return 4
  if (isMd.value) return 3
  if (isSm.value) return 2
  return 1
})

const cardLayout = computed(() => (columns.value === 1 ? 'horizontal' : 'vertical'))
const rowGridClass = computed(() => `w-full grid ${GRID_COLUMN_CLASSES[columns.value]} gap-x-5`)
const skeletonGridClass = computed(() => `w-full grid ${GRID_COLUMN_CLASSES[columns.value]} gap-5`)
const initialSkeletonCount = computed(() => columns.value * 2)

const rows = computed(() => {
  const result: MediaCardItem[][] = []
  for (let index = 0; index < props.items.length; index += columns.value) {
    result.push(props.items.slice(index, index + columns.value))
  }
  return result
})

const rowCount = computed(() => rows.value.length + (props.hasNextPage ? 1 : 0))

const scrollContainer = useScrollContainer()
const listRef = ref<HTMLElement | null>(null)
const scrollMargin = ref(0)

function updateScrollMargin() {
  const container = scrollContainer.value
  const list = listRef.value
  if (!container || !list) return
  scrollMargin.value =
    list.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop
}

const virtualizer = useVirtualizer(
  computed(() => ({
    count: rowCount.value,
    getScrollElement: () => scrollContainer.value,
    estimateSize: () => (columns.value === 1 ? SINGLE_COLUMN_ROW_HEIGHT : MULTI_COLUMN_ROW_HEIGHT),
    overscan: 4,
    scrollMargin: scrollMargin.value,
  })),
)

const virtualRows = computed(() => virtualizer.value.getVirtualItems())
const totalSize = computed(() => virtualizer.value.getTotalSize())

function measureRow(element: Element | ComponentPublicInstance | null) {
  virtualizer.value.measureElement(element as HTMLElement | null)
}

onMounted(() => {
  updateContainerWidth()
  updateScrollMargin()
})
watch(listRef, updateScrollMargin, { flush: 'post' })
watch(columns, () => {
  void nextTick(() => {
    updateScrollMargin()
    virtualizer.value.measure()
  })
})
useResizeObserver(containerRef, () => {
  updateContainerWidth()
  updateScrollMargin()
})
useResizeObserver(scrollContainer, updateScrollMargin)
useResizeObserver(() => listRef.value?.parentElement, updateScrollMargin)

function maybeLoadMore() {
  const container = scrollContainer.value
  if (!container || !props.hasNextPage || props.isLoadingNext || rows.value.length === 0) return
  const { scrollTop, clientHeight, scrollHeight } = container
  if (scrollTop + clientHeight >= scrollHeight - LOAD_MORE_THRESHOLD_PX) {
    emit('loadMore')
  }
}

useEventListener(scrollContainer, 'scroll', maybeLoadMore, { passive: true })
watch([() => props.items.length, () => props.hasNextPage, () => props.isLoadingNext], () =>
  nextTick(maybeLoadMore),
)
</script>

<template>
  <div ref="containerRef" class="w-full">
    <h2 class="sr-only">Список записей</h2>

    <div v-if="!items.length && showSkeleton" :class="skeletonGridClass" class="data-fade-in">
      <RecordCardSkeleton
        v-for="n in initialSkeletonCount"
        :key="n"
        :layout="cardLayout"
        with-badges
      />
    </div>

    <div v-else-if="items.length" ref="listRef" class="data-fade-in w-full">
      <div :style="{ height: `${totalSize}px`, position: 'relative', width: '100%' }">
        <div
          v-for="virtualRow in virtualRows"
          :key="String(virtualRow.key)"
          :data-index="virtualRow.index"
          :ref="measureRow"
          class="absolute top-0 left-0 w-full pb-5"
          :style="{ transform: `translateY(${virtualRow.start - scrollMargin}px)` }"
        >
          <div v-if="virtualRow.index < rows.length" :class="rowGridClass">
            <MediaCard
              v-for="item in rows[virtualRow.index]"
              :key="item.id"
              :item="item"
              :has-episode-column="hasEpisodeColumn"
              :layout="cardLayout"
            />
          </div>

          <div v-else :class="rowGridClass">
            <RecordCardSkeleton v-for="n in columns" :key="n" :layout="cardLayout" with-badges />
          </div>
        </div>
      </div>
    </div>

    <div
      v-else-if="!suppressEmptyState && !isLoading"
      class="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] px-6 py-16 text-center"
    >
      <div
        class="text-muted-foreground flex size-11 items-center justify-center rounded-full border border-white/10 bg-white/[0.04]"
      >
        <SearchX class="size-5" aria-hidden="true" />
      </div>
      <div class="flex flex-col gap-1">
        <p class="text-foreground text-sm font-medium">Ничего не нашлось</p>
        <p class="text-muted-foreground text-xs">
          {{
            hasActiveFilters
              ? 'Попробуй изменить запрос или сбросить активные фильтры'
              : 'В этом разделе пока нет записей'
          }}
        </p>
      </div>
      <Button
        v-if="hasActiveFilters"
        type="button"
        variant="outline"
        size="sm"
        class="mt-1 h-8 gap-1.5 text-xs"
        @click="emit('resetFilters')"
      >
        <RotateCcw class="size-3.5" />
        <span>Сбросить фильтры</span>
      </Button>
    </div>
  </div>
</template>

<style scoped>
.data-fade-in {
  animation: data-fade-in 140ms ease;
}

@keyframes data-fade-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .data-fade-in {
    animation: none;
  }
}
</style>

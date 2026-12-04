<script setup lang="ts">
import { Crown } from '@lucide/vue'
import { computed, ref } from 'vue'
import { Separator } from '@/components/ui/separator'
import { RecordEntity, RecordGenre } from '@/lib/api'
import { GENRE_REGISTRY } from '@/lib/genre-registry'
import SuggestionItemCard from '@/pages/suggestion/components/SuggestionItemCard.vue'
import {
  groupSuggestions,
  type SuggestionSortBy,
} from '@/pages/suggestion/composables/suggestion-groups'

const props = withDefaults(
  defineProps<{
    items: RecordEntity[]
    sortBy: SuggestionSortBy
    editable?: boolean
  }>(),
  { editable: false },
)

const groupedItems = computed(() => groupSuggestions(props.items, props.sortBy))

type GenreValue = `${RecordGenre}`

function getGroupTitle(genre: GenreValue): string {
  return GENRE_REGISTRY[genre].label
}

const genreIcons = Object.fromEntries(
  Object.values(GENRE_REGISTRY).map((entry) => [entry.genre, entry.icon]),
) as Record<GenreValue, (typeof GENRE_REGISTRY)[RecordGenre]['icon']>

const collapsedGenres = ref<Set<string>>(new Set())

function toggleGenreCollapse(genre: string) {
  if (collapsedGenres.value.has(genre)) {
    collapsedGenres.value.delete(genre)
  } else {
    collapsedGenres.value.add(genre)
  }
}
</script>

<template>
  <div>
    <div v-if="$slots.title" class="pb-4">
      <slot name="title" />
    </div>

    <template v-for="({ key: genre, items: groupItems }, index) in groupedItems" :key="genre">
      <Separator v-if="genre !== 'queued' && index > 0" class="mb-5" />
      <div class="mb-6">
        <div v-if="genre === 'queued'" class="mb-3 flex items-center gap-2">
          <Crown class="size-4 text-amber-400" />
          <h2 class="text-base font-semibold text-amber-400">В очереди</h2>
          <span class="text-xs text-muted-foreground">{{ groupItems.length }}</span>
        </div>
        <button
          v-else
          type="button"
          class="mb-3 flex cursor-pointer items-center gap-2 text-base font-semibold text-foreground select-none transition-opacity"
          :class="{ 'opacity-60': collapsedGenres.has(genre) }"
          @click="toggleGenreCollapse(genre)"
        >
          <component :is="genreIcons[genre as GenreValue]" class="size-4 text-muted-foreground" />
          <span>{{ getGroupTitle(genre as GenreValue) }}</span>
          <span class="text-xs font-normal text-muted-foreground">{{ groupItems.length }}</span>
        </button>
        <transition name="collapse">
          <div
            v-if="genre === 'queued' || !collapsedGenres.has(genre)"
            class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 sm:gap-4"
          >
            <SuggestionItemCard
              v-for="item in groupItems"
              :key="item.id"
              :item="item"
              :is-admin="editable"
            />
          </div>
        </transition>
      </div>
    </template>
  </div>
</template>

<style scoped>
.collapse-enter-active {
  transition:
    max-height 1s ease-out,
    opacity 0.5s ease-out;
  overflow: visible;
}

.collapse-leave-active {
  transition:
    max-height 0.5s ease-out,
    opacity 0.5s ease-out;
  overflow: visible;
}

.collapse-enter-from,
.collapse-leave-to {
  max-height: 0;
  opacity: 0;
}

.collapse-enter-to,
.collapse-leave-from {
  max-height: 2000px;
  opacity: 1;
}
</style>

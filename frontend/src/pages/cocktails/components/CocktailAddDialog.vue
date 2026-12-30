<script setup lang="ts">
import { Check, RotateCcw, Search, X } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import type { CocktailShelf } from '@/pages/cocktails/types'
import type { ComponentPublicInstance } from 'vue'

const props = defineProps<{
  open: boolean
  shelves: CocktailShelf[]
  selectedIds: string[]
  isLoading?: boolean
  hasError?: boolean
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  toggle: [id: string]
  clear: []
  retry: []
}>()

const query = ref('')
const selected = computed(() => new Set(props.selectedIds))
const needle = computed(() => query.value.trim().toLowerCase())

const shelfElements = new Map<string, HTMLElement>()

function setShelfRef(id: string, element: Element | ComponentPublicInstance | null) {
  if (element instanceof HTMLElement) {
    shelfElements.set(id, element)
  } else {
    shelfElements.delete(id)
  }
}

function scrollToShelf(id: string) {
  const target = shelfElements.get(id)
  if (!target) return
  const prefersReduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  target.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'start' })
}

// Каждый показ начинается с чистого поиска: прошлый запрос к новой полке не относится.
watch(
  () => props.open,
  (open) => {
    if (open) query.value = ''
  },
)

const ingredientNames = computed(() => {
  const names = new Map<string, string>()
  for (const shelf of props.shelves) {
    for (const ingredient of shelf.ingredients) names.set(ingredient.id, ingredient.name)
  }
  return names
})

const selectedChips = computed(() =>
  props.selectedIds.map((id) => ({ id, name: ingredientNames.value.get(id) ?? id })),
)

const visibleShelves = computed(() =>
  props.shelves
    .map((shelf) => ({
      id: shelf.id,
      title: shelf.title,
      ingredients: shelf.ingredients.filter(
        (ingredient) => needle.value === '' || ingredient.name.toLowerCase().includes(needle.value),
      ),
    }))
    .filter((shelf) => shelf.ingredients.length > 0),
)
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent
      class="max-sm:data-[state=open]:zoom-in-100 max-sm:data-[state=closed]:zoom-out-100 inset-0 flex h-dvh max-h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-3 overflow-hidden rounded-none p-4 sm:inset-auto sm:top-1/2 sm:left-1/2 sm:h-auto sm:max-h-[85dvh] sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-lg sm:p-6"
    >
      <DialogHeader class="flex-row items-baseline justify-between gap-3 pr-10 text-left">
        <DialogTitle>Мой бар</DialogTitle>
        <span class="text-muted-foreground text-xs tabular-nums">
          выбрано: {{ selectedIds.length }}
        </span>
      </DialogHeader>

      <DialogDescription class="sr-only">
        Отметь ингредиенты, которые стоят у тебя на полке
      </DialogDescription>

      <div class="relative">
        <Search
          aria-hidden="true"
          class="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
        />
        <Input
          v-model="query"
          placeholder="Найти ингредиент"
          aria-label="Найти ингредиент"
          class="placeholder:text-muted-foreground/80 h-9 border-white/[0.1] bg-white/[0.03] pr-9 pl-9 focus-visible:border-white/25"
        />
        <button
          v-if="query.length > 0"
          type="button"
          aria-label="Очистить поиск"
          class="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute inset-y-0 end-0 flex cursor-pointer items-center justify-center rounded-r-md px-2.5 transition-colors focus-visible:ring-2 focus-visible:outline-none"
          @click="query = ''"
        >
          <X class="size-4" aria-hidden="true" />
        </button>
      </div>

      <div
        v-if="selectedChips.length > 0"
        class="flex flex-col gap-2 rounded-lg border border-white/[0.08] bg-white/[0.025] p-2.5"
      >
        <div class="flex items-center justify-between gap-2">
          <span class="text-muted-foreground text-[0.6875rem] font-medium">На полке</span>
          <button
            type="button"
            class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex min-h-7 cursor-pointer items-center rounded px-1.5 text-xs transition-colors hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:outline-none"
            @click="emit('clear')"
          >
            Очистить всё
          </button>
        </div>

        <div class="flex max-h-20 flex-wrap gap-1.5 overflow-y-auto pr-1">
          <span
            v-for="chip in selectedChips"
            :key="chip.id"
            class="text-foreground inline-flex min-h-7 items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 py-0.5 pr-1 pl-2.5 text-xs font-medium"
          >
            <span>{{ chip.name }}</span>
            <button
              type="button"
              class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:outline-none"
              :aria-label="`Убрать «${chip.name}»`"
              @click="emit('toggle', chip.id)"
            >
              <X class="size-3" aria-hidden="true" />
            </button>
          </span>
        </div>
      </div>

      <nav
        v-if="needle === '' && !isLoading && !hasError && visibleShelves.length > 1"
        aria-label="Полки каталога"
        class="flex max-w-full min-w-0 shrink-0 [scrollbar-width:none] items-center gap-1.5 overflow-x-auto pb-0.5 max-sm:[mask-image:linear-gradient(to_right,black_calc(100%-24px),transparent)] max-sm:pr-6 sm:flex-wrap sm:overflow-visible [&::-webkit-scrollbar]:hidden"
      >
        <button
          v-for="shelf in visibleShelves"
          :key="shelf.id"
          type="button"
          class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex h-7 shrink-0 cursor-pointer items-center rounded-full border border-white/10 bg-white/[0.03] px-2.5 text-xs transition-colors hover:border-white/20 hover:bg-white/[0.08] focus-visible:ring-2 focus-visible:outline-none"
          @click="scrollToShelf(shelf.id)"
        >
          {{ shelf.title }}
        </button>
      </nav>

      <div class="min-h-0 flex-1 overflow-y-auto pr-1">
        <div v-if="isLoading" class="flex flex-col gap-2">
          <Skeleton v-for="n in 5" :key="n" class="h-11 w-full rounded-lg" aria-hidden="true" />
        </div>

        <ErrorRetry
          v-else-if="hasError && visibleShelves.length === 0"
          variant="block"
          message="Не удалось загрузить каталог ингредиентов"
          @retry="emit('retry')"
        />

        <template v-else>
          <section
            v-for="shelf in visibleShelves"
            :key="shelf.id"
            :ref="(el) => setShelfRef(shelf.id, el)"
            class="mb-4 flex scroll-mt-1 flex-col gap-2 last:mb-1"
          >
            <h3
              class="text-muted-foreground text-[0.6875rem] font-medium tracking-[0.05em] uppercase"
            >
              {{ shelf.title }}
            </h3>

            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="ingredient in shelf.ingredients"
                :key="ingredient.id"
                type="button"
                class="focus-visible:ring-ring inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none sm:min-h-8"
                :class="
                  selected.has(ingredient.id)
                    ? 'text-foreground border-amber-500/40 bg-amber-500/15'
                    : 'text-muted-foreground hover:text-foreground border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.08]'
                "
                :aria-pressed="selected.has(ingredient.id)"
                @click="emit('toggle', ingredient.id)"
              >
                <Check
                  v-if="selected.has(ingredient.id)"
                  class="size-3.5 shrink-0 text-amber-400"
                  aria-hidden="true"
                />
                {{ ingredient.name }}
              </button>
            </div>
          </section>

          <div
            v-if="visibleShelves.length === 0"
            class="flex flex-col items-center gap-3 py-10 text-center"
          >
            <p class="text-muted-foreground text-sm">Ничего не нашлось</p>
            <Button
              v-if="query.length > 0"
              type="button"
              variant="outline"
              size="sm"
              class="h-8 gap-1.5 border-white/15 bg-white/[0.03] text-xs hover:bg-white/[0.08]"
              @click="query = ''"
            >
              <RotateCcw class="size-3.5" aria-hidden="true" />
              <span>Сбросить поиск</span>
            </Button>
          </div>
        </template>
      </div>

      <DialogFooter class="border-t border-white/[0.08] pt-3">
        <Button class="w-full sm:w-auto" @click="emit('update:open', false)">Готово</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>

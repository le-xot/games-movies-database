<script setup lang="ts">
import { ArrowRightLeft, Plus, X } from '@lucide/vue'
import { computed } from 'vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { pluralRu } from '@/utils/plural-ru'

interface BarChip {
  id: string
  name: string
}

const INGREDIENT_FORMS = ['ингредиент', 'ингредиента', 'ингредиентов'] as const

const props = defineProps<{
  chips: BarChip[]
  isLoading?: boolean
  /** Недоступно для редактирования: нет входа или ошибка загрузки бара. */
  readonly?: boolean
  hasLoadError?: boolean
  guestImportCount?: number
}>()

const emit = defineEmits<{
  remove: [id: string]
  add: []
  importGuest: []
}>()

const countLabel = computed(() => {
  if (props.isLoading || props.hasLoadError) return ''
  const count = props.chips.length
  if (count === 0) return 'пусто'
  return `${count} ${pluralRu(count, INGREDIENT_FORMS)}`
})

const guestImportLabel = computed(() => {
  const count = props.guestImportCount ?? 0
  return `Перенести ${count} ${pluralRu(count, INGREDIENT_FORMS)} из гостевого бара`
})
</script>

<template>
  <div
    class="flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] p-3.5 sm:p-4"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-baseline gap-2">
        <span class="text-foreground text-xs font-medium">На полке</span>
        <span v-if="countLabel" class="text-muted-foreground text-xs tabular-nums">
          {{ countLabel }}
        </span>
      </div>

      <Button
        v-if="!readonly && !isLoading && (guestImportCount ?? 0) > 0 && chips.length === 0"
        type="button"
        variant="outline"
        size="sm"
        class="h-8 gap-1.5 rounded-full border-white/15 bg-white/[0.03] text-xs hover:bg-white/[0.08]"
        @click="emit('importGuest')"
      >
        <ArrowRightLeft class="size-3.5" aria-hidden="true" />
        <span>{{ guestImportLabel }}</span>
      </Button>
    </div>

    <div v-if="isLoading" class="flex flex-wrap gap-2">
      <Skeleton v-for="n in 3" :key="n" class="h-8 w-24 rounded-full" aria-hidden="true" />
    </div>

    <div v-else class="flex flex-wrap items-center gap-2">
      <span v-if="chips.length === 0 && readonly" class="text-muted-foreground text-xs">
        {{ hasLoadError ? 'Бар не загрузился' : 'Бар недоступен' }}
      </span>

      <span
        v-for="chip in chips"
        :key="chip.id"
        class="text-foreground inline-flex min-h-8 items-center gap-1 rounded-full border border-white/15 bg-white/[0.06] py-0.5 pr-1 pl-3 text-xs font-medium transition-colors hover:bg-white/[0.12]"
      >
        <span>{{ chip.name }}</span>
        <button
          v-if="!readonly"
          type="button"
          class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:outline-none"
          :aria-label="`Убрать ингредиент «${chip.name}»`"
          @click="emit('remove', chip.id)"
        >
          <X class="size-3.5" aria-hidden="true" />
        </button>
      </span>

      <button
        v-if="!readonly"
        type="button"
        class="text-foreground focus-visible:ring-ring inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium transition-colors hover:border-amber-500/45 hover:bg-amber-500/15 focus-visible:ring-2 focus-visible:outline-none"
        @click="emit('add')"
      >
        <Plus class="size-3.5 text-amber-400" aria-hidden="true" />
        <span>Добавить ингредиент…</span>
      </button>
    </div>
  </div>
</template>

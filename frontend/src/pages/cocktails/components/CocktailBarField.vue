<script setup lang="ts">
import { Plus, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

interface BarChip {
  id: string
  name: string
}

defineProps<{
  chips: BarChip[]
  isLoading?: boolean
  /** Свой бар недоступен до входа: править набор нечем. */
  readonly?: boolean
}>()

const emit = defineEmits<{
  remove: [id: string]
  add: []
}>()
</script>

<template>
  <div class="rounded-xl border border-white/10 p-3">
    <div v-if="isLoading" class="flex flex-wrap gap-2">
      <Skeleton v-for="n in 3" :key="n" class="h-7 w-24 rounded-full" aria-hidden="true" />
    </div>

    <div v-else class="flex flex-wrap items-center gap-2">
      <span v-if="chips.length === 0" class="text-muted-foreground px-1 text-sm">
        {{ readonly ? 'Бар недоступен' : 'Бар пуст' }}
      </span>

      <span
        v-for="chip in chips"
        :key="chip.id"
        class="text-foreground/90 inline-flex items-center gap-1 rounded-full border border-white/15 py-0.5 pr-1 pl-2.5 text-xs"
      >
        {{ chip.name }}
        <button
          type="button"
          class="text-muted-foreground hover:text-foreground cursor-pointer rounded-full p-0.5 transition-colors hover:bg-white/10"
          :aria-label="`Убрать ингредиент «${chip.name}»`"
          @click="emit('remove', chip.id)"
        >
          <X class="size-3" />
        </button>
      </span>

      <Button
        v-if="!readonly"
        variant="outline"
        size="sm"
        class="rounded-full"
        @click="emit('add')"
      >
        <Plus />
        Добавить ингредиент…
      </Button>
    </div>
  </div>
</template>

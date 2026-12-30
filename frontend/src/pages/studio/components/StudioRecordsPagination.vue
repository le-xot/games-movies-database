<script setup lang="ts">
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { computed } from 'vue'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  buildPageRange,
  STUDIO_PAGE_SIZES,
  type StudioPageSize,
} from '@/pages/studio/composables/studio-records-helpers'

const props = defineProps<{
  page: number
  limit: StudioPageSize
  total: number
  totalPages: number
  rangeStart: number
  rangeEnd: number
}>()

const emit = defineEmits<{
  'update:page': [page: number]
  'update:limit': [limit: StudioPageSize]
}>()

const pageRange = computed(() => buildPageRange(props.page, props.totalPages))

function handleLimitChange(value: unknown) {
  const num = Number(value)
  if ((STUDIO_PAGE_SIZES as readonly number[]).includes(num)) {
    emit('update:limit', num as StudioPageSize)
  }
}
</script>

<template>
  <div v-if="total > 0" class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
    <div class="text-muted-foreground flex items-center gap-2.5 text-xs">
      <span class="tabular-nums">Показано {{ rangeStart }}–{{ rangeEnd }} из {{ total }}</span>
      <Select :model-value="String(limit)" @update:model-value="handleLimitChange">
        <SelectTrigger
          aria-label="Записей на странице"
          class="h-8 w-[108px] border-white/[0.1] bg-white/[0.03] text-xs tabular-nums"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem
            v-for="size in STUDIO_PAGE_SIZES"
            :key="size"
            :value="String(size)"
            class="tabular-nums"
          >
            {{ size }} на стр.
          </SelectItem>
        </SelectContent>
      </Select>
    </div>

    <nav v-if="totalPages > 1" aria-label="Страницы списка записей" class="flex items-center gap-1">
      <Button
        variant="outline"
        size="icon"
        class="size-8"
        :disabled="page <= 1"
        aria-label="Предыдущая страница"
        @click="emit('update:page', page - 1)"
      >
        <ChevronLeft class="size-4" aria-hidden="true" />
      </Button>

      <template v-for="(entry, idx) in pageRange" :key="`${entry}-${idx}`">
        <span
          v-if="entry === 'ellipsis'"
          class="text-muted-foreground flex size-8 items-center justify-center text-xs"
        >
          …
        </span>
        <Button
          v-else
          size="sm"
          :variant="entry === page ? 'secondary' : 'ghost'"
          class="size-8 p-0 text-xs tabular-nums"
          :aria-current="entry === page ? 'page' : undefined"
          @click="emit('update:page', entry)"
        >
          {{ entry }}
        </Button>
      </template>

      <Button
        variant="outline"
        size="icon"
        class="size-8"
        :disabled="page >= totalPages"
        aria-label="Следующая страница"
        @click="emit('update:page', page + 1)"
      >
        <ChevronRight class="size-4" aria-hidden="true" />
      </Button>
    </nav>
  </div>
</template>

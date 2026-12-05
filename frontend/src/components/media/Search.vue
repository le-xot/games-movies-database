<script setup lang="ts">
import { Search, X } from '@lucide/vue'
import FilterGrade from '@/components/media/FilterGrade.vue'
import FilterStatus from '@/components/media/FilterStatus.vue'
import { Input } from '@/components/ui/input'
import { RecordGrade, RecordStatus } from '@/lib/api'

const searchValue = defineModel<string>('value', { required: true })

const props = defineProps<{
  statusesFilter?: RecordStatus[] | null
  gradeFilter?: RecordGrade[] | null
}>()

const emit = defineEmits<{
  'update:statusesFilter': [value: RecordStatus[] | null]
  'update:gradeFilter': [value: RecordGrade[] | null]
}>()

function clearSearch() {
  searchValue.value = ''
}
</script>

<template>
  <div class="flex items-center gap-2">
    <div class="relative min-w-0 flex-1">
      <Search
        aria-hidden="true"
        class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        v-model:model-value="searchValue"
        class="h-9 bg-white/[0.03] pl-9 pr-9 border-white/[0.1] placeholder:text-muted-foreground/80 focus-visible:border-white/25"
        placeholder="Искать по названию"
        aria-label="Искать по названию"
      />
      <button
        v-if="searchValue.length > 0"
        type="button"
        aria-label="Очистить поиск"
        class="absolute inset-y-0 end-0 flex cursor-pointer items-center justify-center px-2.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:text-foreground"
        @click="clearSearch"
      >
        <X class="size-4" />
      </button>
    </div>

    <div v-if="props.statusesFilter !== undefined" class="flex shrink-0 items-center gap-2">
      <FilterStatus
        :value="props.statusesFilter ?? null"
        @update="emit('update:statusesFilter', $event)"
      />
      <FilterGrade
        :value="props.gradeFilter ?? null"
        @update="emit('update:gradeFilter', $event)"
      />
    </div>
  </div>
</template>

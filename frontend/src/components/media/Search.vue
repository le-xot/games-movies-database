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
        class="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
      />
      <Input
        v-model:model-value="searchValue"
        class="placeholder:text-muted-foreground/80 h-9 border-white/[0.1] bg-white/[0.03] pr-9 pl-9 focus-visible:border-white/25"
        placeholder="Искать по названию"
        aria-label="Искать по названию"
      />
      <button
        v-if="searchValue.length > 0"
        type="button"
        aria-label="Очистить поиск"
        class="text-muted-foreground hover:text-foreground focus-visible:ring-ring focus-visible:text-foreground absolute inset-y-0 end-0 flex cursor-pointer items-center justify-center rounded-md px-2.5 transition-colors focus-visible:ring-2 focus-visible:outline-none"
        @click="clearSearch"
      >
        <X class="size-4" aria-hidden="true" />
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

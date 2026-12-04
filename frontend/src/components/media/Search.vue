<script setup lang="ts">
import { XIcon } from '@lucide/vue'
import { computed } from 'vue'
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

const placeholder = computed(() => 'Искать по названию')

function clearSearch() {
  searchValue.value = ''
}
</script>

<template>
  <div class="flex items-center gap-2">
    <div class="relative min-w-0 flex-1">
      <Input v-model:model-value="searchValue" class="pr-10" :placeholder="placeholder" />
      <span
        class="absolute inset-y-0 end-0 flex cursor-pointer items-center justify-center px-2"
        @click="clearSearch"
      >
        <XIcon class="size-4 text-muted-foreground" />
      </span>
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

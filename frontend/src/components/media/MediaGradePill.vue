<script setup lang="ts">
import { computed } from 'vue'
import { GRADE_VOCABULARY } from '@/lib/record-vocabulary'
import type { RecordGrade } from '@/lib/api'

const props = defineProps<{
  grade: RecordGrade
}>()

const entry = computed(() => GRADE_VOCABULARY[props.grade])

const pillStyle = computed(() => ({
  backgroundColor: `color-mix(in srgb, ${entry.value.tone} 36%, #141416)`,
  borderColor: `color-mix(in srgb, ${entry.value.tone} 72%, transparent)`,
}))
</script>

<template>
  <span
    :title="entry.label"
    class="inline-flex min-w-0 max-w-full items-center gap-1 rounded-md border px-1.5 py-1 text-[0.6875rem] font-medium leading-none text-zinc-100"
    :style="pillStyle"
  >
    <span class="shrink-0 leading-none" aria-hidden="true">{{ entry.name }}</span>
    <span class="truncate">{{ entry.label }}</span>
  </span>
</template>

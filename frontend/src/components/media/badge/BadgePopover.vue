<script setup lang="ts" generic="T extends RecordStatus | RecordGrade | RecordGenre">
import { computed, toRef, type Ref } from 'vue'
import { useBadgeCol } from '@/components/media/badge/composables/use-badge-col'
import {
  BadgeOptions,
  SelectKind,
  useBadgeSelect,
} from '@/components/media/badge/composables/use-badge-select'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { RecordGenre, RecordGrade, RecordStatus } from '@/lib/api'

type ValueSelect = T | undefined

const props = withDefaults(
  defineProps<{
    kind: SelectKind
    value: ValueSelect
    compact?: boolean
    editable?: boolean
  }>(),
  { compact: false, editable: false },
)
const emits = defineEmits<{ update: [ValueSelect] }>()
const selectValue = toRef(props, 'value')

const { handleUpdateValue } = useBadgeCol<T | undefined>(selectValue as Ref<T | undefined>, emits)

const select = useBadgeSelect()
const data = computed(() => {
  const tags: Record<string, BadgeOptions> =
    props.kind === 'status' ? select.statusTags : select.gradeTags
  const tag = tags[selectValue.value ?? '']
  const options = props.kind === 'status' ? select.statusOptions : select.gradeOptions
  return {
    tag: tag ?? null,
    options,
  }
})

const placeholder = computed(() => {
  if (!data.value.tag) return 'Нет данных'
  return data.value.tag.name
})

function handleSelect(value: string) {
  handleUpdateValue(value as T | undefined)
}
</script>

<template>
  <!-- COMPACT -->
  <template v-if="compact">
    <Popover v-if="editable">
      <PopoverTrigger as-child>
        <div
          class="inline-flex h-6 w-fit cursor-pointer items-center justify-center rounded-full px-2 text-[0.625rem] font-semibold text-white/80! select-none sm:h-7 sm:px-3 sm:text-xs"
          :class="data.tag?.class ?? 'border-input border'"
        >
          <span class="whitespace-nowrap">{{ placeholder }}</span>
        </div>
      </PopoverTrigger>
      <PopoverContent align="center" side="bottom" :side-offset="4" class="w-auto p-3">
        <div class="grid grid-cols-1 gap-2">
          <button
            v-for="option in data.options"
            :key="option.value"
            class="flex h-8 cursor-pointer items-center justify-center rounded-md border px-4 text-xs font-semibold whitespace-nowrap text-white/80! transition-opacity hover:opacity-80"
            :class="option.class"
            @click="handleSelect(option.value)"
          >
            {{ option.label }}
          </button>
        </div>
      </PopoverContent>
    </Popover>
    <div
      v-else
      class="inline-flex h-6 w-fit cursor-default items-center justify-center rounded-full px-2 text-[0.625rem] font-semibold select-none sm:h-7 sm:px-3 sm:text-xs"
      :class="data.tag?.class ?? 'border-input border'"
    >
      <span class="whitespace-nowrap text-white/80!">{{ placeholder }}</span>
    </div>
  </template>

  <!-- DEFAULT -->
  <template v-else>
    <Popover v-if="editable">
      <PopoverTrigger as-child>
        <div
          class="relative flex h-9 w-full min-w-28 cursor-pointer items-center justify-center rounded-md text-xs font-semibold text-white/80! select-none"
          :class="data.tag?.class ?? 'border-input border'"
        >
          <span class="absolute inset-0 flex w-full items-center justify-center">
            {{ placeholder }}
          </span>
        </div>
      </PopoverTrigger>
      <PopoverContent align="center" side="bottom" :side-offset="4" class="w-auto p-3">
        <div class="grid grid-cols-1 gap-2">
          <button
            v-for="option in data.options"
            :key="option.value"
            class="flex h-8 cursor-pointer items-center justify-center rounded-md border px-4 text-xs font-semibold whitespace-nowrap text-white/80! transition-opacity hover:opacity-80"
            :class="option.class"
            @click="handleSelect(option.value)"
          >
            {{ option.label }}
          </button>
        </div>
      </PopoverContent>
    </Popover>
    <div
      v-else
      class="relative flex h-9 w-full min-w-28 cursor-default items-center justify-center rounded-md text-xs font-semibold select-none"
      :class="data.tag?.class ?? 'border-input border'"
    >
      <span class="absolute inset-0 flex w-full items-center justify-center text-white/80!">
        {{ placeholder }}
      </span>
    </div>
  </template>
</template>

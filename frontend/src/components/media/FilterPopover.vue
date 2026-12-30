<script setup lang="ts" generic="T extends string">
import { Check, ListFilter, X } from '@lucide/vue'
import { computed } from 'vue'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Component } from 'vue'

export interface FilterOption<T extends string = string> {
  value: T
  name: string
  label?: string
  class?: string
}

const props = defineProps<{
  value: T[] | null
  options: FilterOption<T>[]
  icon?: Component
  label?: string
}>()

const emit = defineEmits<{
  update: [value: T[] | null]
}>()

function toggleItem(item: T) {
  const newValue = props.value
    ? props.value.includes(item)
      ? props.value.filter((s) => s !== item)
      : [...props.value, item]
    : [item]
  emit('update', newValue.length ? newValue : null)
}

function isSelected(value: T): boolean {
  return props.value?.includes(value) ?? false
}

function resetFilter() {
  emit('update', null)
}

const selectedCount = computed(() => props.value?.length ?? 0)
</script>

<template>
  <Popover>
    <PopoverTrigger as-child>
      <Button
        variant="outline"
        size="sm"
        :aria-label="
          props.label
            ? selectedCount > 0
              ? `${props.label} (${selectedCount})`
              : props.label
            : undefined
        "
        :title="props.label"
        class="relative h-9 gap-1.5 text-xs transition-colors"
        :class="
          selectedCount > 0
            ? 'text-foreground border-white/25 bg-white/[0.08] hover:bg-white/[0.12]'
            : 'text-muted-foreground hover:text-foreground border-white/[0.1] bg-white/[0.03] hover:bg-white/[0.08]'
        "
      >
        <component :is="props.icon ?? ListFilter" class="size-3.5" aria-hidden="true" />
        <span v-if="props.label" class="hidden md:inline">{{ props.label }}</span>
        <span
          v-if="selectedCount > 0"
          class="bg-primary text-primary-foreground ml-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[0.6875rem] font-semibold tabular-nums"
        >
          {{ selectedCount }}
        </span>
      </Button>
    </PopoverTrigger>

    <PopoverContent align="end" :side-offset="6" class="w-56 p-2">
      <div class="grid grid-cols-1 gap-1.5">
        <button
          v-for="option in options"
          :key="option.value"
          type="button"
          class="focus-visible:ring-ring relative flex h-9 cursor-pointer items-center justify-center rounded-md border px-3 text-xs font-medium whitespace-nowrap text-white/95! transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:outline-none"
          :class="[
            option.class,
            isSelected(option.value) && 'ring-offset-background ring-2 ring-white ring-offset-1',
          ]"
          @click="toggleItem(option.value)"
        >
          <span v-if="option.label" class="flex items-center gap-1.5">
            <span>{{ option.name }}</span>
            <span>{{ option.label }}</span>
          </span>
          <span v-else>{{ option.name }}</span>
          <Check
            v-if="isSelected(option.value)"
            class="absolute right-2 size-3.5 text-white drop-shadow"
          />
        </button>
      </div>
      <div v-if="selectedCount > 0" class="border-border mt-2 border-t pt-2">
        <button
          type="button"
          class="text-muted-foreground hover:text-foreground flex h-8 w-full cursor-pointer items-center justify-center gap-1 rounded-md text-xs transition-colors hover:bg-white/[0.06]"
          @click="resetFilter"
        >
          <X class="size-3.5" />
          Сбросить фильтр
        </button>
      </div>
    </PopoverContent>
  </Popover>
</template>

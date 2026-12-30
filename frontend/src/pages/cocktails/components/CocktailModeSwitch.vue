<script setup lang="ts">
import type { CocktailBarMode } from '@/pages/cocktails/composables/use-cocktail-bar'

defineProps<{
  modelValue: CocktailBarMode
}>()

const emit = defineEmits<{
  'update:modelValue': [value: CocktailBarMode]
}>()

const OPTIONS = [
  { value: 'mine', label: 'Мой бар', hint: 'Набор сохраняется в аккаунте' },
  { value: 'guest', label: 'Гость', hint: 'Набор живёт только в этом браузере' },
] as const
</script>

<template>
  <div class="flex flex-col items-start gap-1 sm:items-end">
    <div
      class="inline-flex rounded-lg border border-white/[0.08] bg-white/[0.03] p-0.5"
      role="group"
      aria-label="Чей бар используем"
    >
      <button
        v-for="option in OPTIONS"
        :key="option.value"
        type="button"
        class="focus-visible:ring-ring inline-flex min-h-8 cursor-pointer items-center justify-center rounded-md px-3 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
        :class="
          modelValue === option.value
            ? 'text-foreground bg-amber-500/15 ring-1 ring-amber-500/30 ring-inset'
            : 'text-muted-foreground hover:text-foreground'
        "
        :aria-pressed="modelValue === option.value"
        @click="emit('update:modelValue', option.value)"
      >
        {{ option.label }}
      </button>
    </div>
    <p class="text-muted-foreground text-xs sm:text-right">
      {{ OPTIONS.find((option) => option.value === modelValue)?.hint }}
    </p>
  </div>
</template>

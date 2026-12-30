<script setup lang="ts">
import { CornerDownLeft, Delete } from '@lucide/vue'
import { useWordleDrag } from '@/pages/wordle/composables/use-wordle-drag'
import {
  KEY_STATE_CLASS,
  LETTER_STATE_ARIA_LABEL,
  WORDLE_KEYBOARD_ROWS,
} from '@/pages/wordle/constants/wordle-constants'
import type { WordleLetterState } from '@/lib/api'

const props = defineProps<{
  letterStates: Partial<Record<string, WordleLetterState>>
  disabled?: boolean
}>()

const emit = defineEmits<{
  letter: [letter: string]
  enter: []
  backspace: []
}>()

const { startDrag } = useWordleDrag()

function keyClass(key: string) {
  const state = props.letterStates[key]
  if (!state) return 'bg-zinc-500 text-white'
  return KEY_STATE_CLASS[state]
}

function keyAriaLabel(key: string): string | undefined {
  if (key === 'enter') return 'Ввод'
  if (key === 'backspace') return 'Удалить'
  const state = props.letterStates[key]
  return state ? `${key} — ${LETTER_STATE_ARIA_LABEL[state]}` : undefined
}

function onKeyPointerDown(event: PointerEvent, key: string) {
  if (props.disabled || key.length > 1) return
  startDrag(event, {
    letter: key,
    source: { kind: 'keyboard' },
    element: event.currentTarget as HTMLElement,
  })
}

function handleKey(key: string) {
  if (props.disabled) return
  if (key === 'enter') {
    emit('enter')
    return
  }
  if (key === 'backspace') {
    emit('backspace')
    return
  }
  emit('letter', key)
}
</script>

<template>
  <div
    role="group"
    aria-label="Клавиатура"
    class="mx-auto flex w-full max-w-[var(--wordle-keyboard-width,500px)] flex-col gap-[var(--wordle-gap,6px)]"
  >
    <div
      v-for="(row, rowIndex) in WORDLE_KEYBOARD_ROWS"
      :key="rowIndex"
      class="flex justify-center gap-[3px] sm:gap-[var(--wordle-gap,6px)]"
    >
      <button
        v-for="key in row"
        :key="key"
        type="button"
        class="focus-visible:ring-ring flex h-[var(--wordle-key,48px)] min-w-0 flex-1 items-center justify-center rounded text-[length:var(--wordle-key-text,0.875rem)] font-semibold uppercase transition-colors select-none focus-visible:ring-2 focus-visible:outline-none active:opacity-70 disabled:opacity-50"
        :class="[keyClass(key), key.length > 1 ? 'grow-[1.5]' : 'touch-none']"
        :aria-label="keyAriaLabel(key)"
        :disabled="disabled"
        @pointerdown="onKeyPointerDown($event, key)"
        @click="handleKey(key)"
      >
        <CornerDownLeft
          v-if="key === 'enter'"
          class="size-[var(--wordle-key-icon,20px)]"
          aria-hidden="true"
        />
        <Delete
          v-else-if="key === 'backspace'"
          class="size-[var(--wordle-key-icon,20px)]"
          aria-hidden="true"
        />
        <span v-else>{{ key }}</span>
      </button>
    </div>
  </div>
</template>

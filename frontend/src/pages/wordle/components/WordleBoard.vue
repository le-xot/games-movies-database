<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useWordleDrag } from '@/pages/wordle/composables/use-wordle-drag'
import {
  LETTER_STATE_ARIA_LABEL,
  LETTER_STATE_CLASS,
  emptyGuessCells,
  hintLetters,
} from '@/pages/wordle/constants/wordle-constants'
import type { WordleGuessStateDTO, WordleLetterState } from '@/lib/api'
import type { WordleGuessCell } from '@/pages/wordle/constants/wordle-constants'

const props = defineProps<{
  guesses: WordleGuessStateDTO[]
  cells: WordleGuessCell[]
  wordLength: number
  maxAttempts: number
  shaking: boolean
  disabled?: boolean
}>()

interface BoardCell {
  letter: string
  state?: WordleLetterState
  hint?: WordleGuessCell
}

const emptyRow = () => Array.from({ length: props.wordLength }, () => ({ letter: '' }))

// Подсказка нужна только пока игрок может вводить: в завершённой партии пустые
// строки остаются пустыми, иначе серые буквы выглядят как недоигранный ход.
const hints = computed<WordleGuessCell[]>(() =>
  props.disabled ? emptyGuessCells(props.wordLength) : hintLetters(props.guesses, props.wordLength),
)

const rows = computed<BoardCell[][]>(() => {
  const result: BoardCell[][] = []

  for (let index = 0; index < props.maxAttempts; index++) {
    const guess = props.guesses[index]

    if (guess) {
      result.push(
        guess.word.split('').map((letter, letterIndex) => ({
          letter,
          state: guess.states[letterIndex],
        })),
      )
      continue
    }

    if (index === props.guesses.length) {
      result.push(
        Array.from({ length: props.wordLength }, (_, letterIndex) => ({
          letter: props.cells[letterIndex] ?? '',
          hint: hints.value[letterIndex] ?? null,
        })),
      )
      continue
    }

    result.push(emptyRow())
  }

  return result
})

const animatedRow = ref(-1)
const isMounted = ref(false)
const lastGuessAnnouncement = ref('')

const { dragState, startDrag } = useWordleDrag()

function cellAriaLabel(cell: BoardCell, cellIndex: number): string {
  const position = cellIndex + 1
  if (cell.state && cell.letter) {
    return `${cell.letter.toUpperCase()} — ${LETTER_STATE_ARIA_LABEL[cell.state]}`
  }
  if (cell.letter) {
    return `Буква ${cell.letter.toUpperCase()}, клетка ${position}`
  }
  if (cell.hint) {
    return `Подсказка ${cell.hint.toUpperCase()}, клетка ${position}`
  }
  return `Пусто, клетка ${position}`
}

const activeRowIndex = computed(() => props.guesses.length)
const canDrag = computed(() => !props.disabled && activeRowIndex.value < props.maxAttempts)

function isDragRow(rowIndex: number) {
  return canDrag.value && rowIndex === activeRowIndex.value
}

function isDropTarget(cellIndex: number, rowIndex: number) {
  return isDragRow(rowIndex) && dragState.value?.targetCell === cellIndex
}

function isDragSource(cellIndex: number, rowIndex: number) {
  const drag = dragState.value
  return isDragRow(rowIndex) && drag?.source.kind === 'board' && drag.source.index === cellIndex
}

function onCellPointerDown(
  event: PointerEvent,
  cell: BoardCell,
  cellIndex: number,
  rowIndex: number,
) {
  if (!isDragRow(rowIndex) || !cell.letter) return
  startDrag(event, {
    letter: cell.letter,
    source: { kind: 'board', index: cellIndex },
    element: event.currentTarget as HTMLElement,
  })
}

watch(
  () => props.guesses.length,
  (length, previous) => {
    if (!isMounted.value || length <= previous) return
    const latest = props.guesses[length - 1]
    if (latest) {
      const parts = latest.word
        .split('')
        .map((letter, idx) => {
          const st = latest.states[idx]
          return st
            ? `${letter.toUpperCase()} — ${LETTER_STATE_ARIA_LABEL[st]}`
            : letter.toUpperCase()
        })
        .join(', ')
      lastGuessAnnouncement.value = `Попытка ${length}: ${parts}`
    }
    animatedRow.value = length - 1
    setTimeout(() => {
      animatedRow.value = -1
    }, 800)
  },
)

onMounted(() => {
  isMounted.value = true
})
</script>

<template>
  <div>
    <p class="sr-only" aria-live="polite" aria-atomic="true">
      {{ lastGuessAnnouncement }}
    </p>
    <div
      class="flex flex-col gap-[var(--wordle-gap,6px)]"
      role="grid"
      aria-label="Игровое поле"
      data-wordle-board
    >
      <div
        v-for="(row, rowIndex) in rows"
        :key="rowIndex"
        role="row"
        class="flex justify-center gap-[var(--wordle-gap,6px)]"
        :class="{ 'animate-shake': shaking && rowIndex === props.guesses.length }"
      >
        <div
          v-for="(cell, cellIndex) in row"
          :key="cellIndex"
          role="gridcell"
          :aria-label="cellAriaLabel(cell, cellIndex)"
          class="flex size-[var(--wordle-tile,52px)] items-center justify-center border-2 text-[length:var(--wordle-letter,24px)] font-bold uppercase sm:size-[var(--wordle-tile-sm,62px)] sm:text-[length:var(--wordle-letter-sm,30px)]"
          :class="[
            cell.state
              ? LETTER_STATE_CLASS[cell.state]
              : cell.letter
                ? 'border-zinc-500 bg-transparent text-white'
                : cell.hint
                  ? 'border-zinc-700 bg-transparent text-zinc-500'
                  : 'border-zinc-700 bg-transparent text-white',
            animatedRow === rowIndex ? 'animate-flip' : '',
            isDropTarget(cellIndex, rowIndex) ? 'ring-2 ring-zinc-300' : '',
            isDragSource(cellIndex, rowIndex) ? 'opacity-40' : '',
            isDragRow(rowIndex) && cell.letter
              ? 'cursor-grab touch-none select-none active:cursor-grabbing'
              : '',
          ]"
          :data-wordle-drop="isDragRow(rowIndex) ? cellIndex : undefined"
          :data-wordle-hint="!cell.letter && cell.hint ? cell.hint : undefined"
          :style="animatedRow === rowIndex ? { animationDelay: `${cellIndex * 120}ms` } : undefined"
          @pointerdown="onCellPointerDown($event, cell, cellIndex, rowIndex)"
        >
          {{ cell.letter || cell.hint }}
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
@keyframes wordle-flip {
  0% {
    transform: rotateX(0deg);
  }
  50% {
    transform: rotateX(90deg);
  }
  100% {
    transform: rotateX(0deg);
  }
}

@keyframes wordle-shake {
  0%,
  100% {
    transform: translateX(0);
  }
  20%,
  60% {
    transform: translateX(-6px);
  }
  40%,
  80% {
    transform: translateX(6px);
  }
}

.animate-flip {
  animation: wordle-flip 600ms ease both;
}

.animate-shake {
  animation: wordle-shake 400ms ease;
}

@media (prefers-reduced-motion: reduce) {
  .animate-flip,
  .animate-shake {
    animation: none;
  }
}
</style>

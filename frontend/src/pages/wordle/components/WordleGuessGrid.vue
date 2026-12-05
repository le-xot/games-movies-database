<script setup lang="ts">
import { LETTER_STATE_CLASS } from '@/pages/wordle/constants/wordle-constants'
import type { WordleLetterState } from '@/lib/api'

const props = defineProps<{
  guesses: { states: WordleLetterState[] }[]
}>()
</script>

<template>
  <div class="flex flex-col items-center gap-1" role="img" aria-label="Сетка попыток">
    <div v-for="(guess, rowIndex) in props.guesses" :key="rowIndex" class="flex gap-1">
      <span
        v-for="(state, cellIndex) in guess.states"
        :key="cellIndex"
        class="size-3 rounded-[2px]"
        :class="LETTER_STATE_CLASS[state]"
      />
    </div>
  </div>
</template>

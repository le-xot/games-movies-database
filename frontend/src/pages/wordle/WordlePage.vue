<script setup lang="ts">
import { storeToRefs } from 'pinia'
import WordleLoadingSkeleton from '@/pages/wordle/components/WordleLoadingSkeleton.vue'
import WordlePlay from '@/pages/wordle/components/WordlePlay.vue'
import { useUser } from '@/stores/use-user'

const { isPending } = storeToRefs(useUser())
</script>

<template>
  <WordleLoadingSkeleton v-if="isPending" />
  <WordlePlay v-else />
</template>

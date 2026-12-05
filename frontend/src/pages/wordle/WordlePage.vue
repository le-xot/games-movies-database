<script setup lang="ts">
import { storeToRefs } from 'pinia'
import WordlePlay from '@/pages/wordle/components/WordlePlay.vue'
import { useUser } from '@/stores/use-user'

const { isPending } = storeToRefs(useUser())
</script>

<template>
  <WordlePlay v-if="!isPending" />
</template>

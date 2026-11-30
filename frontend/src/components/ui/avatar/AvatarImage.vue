<script setup lang="ts">
import { AvatarImage } from 'reka-ui'
import type { AvatarImageProps } from 'reka-ui'
import type { ImgHTMLAttributes } from 'vue'

interface Props
  extends AvatarImageProps, /* @vue-ignore */ Omit<ImgHTMLAttributes, keyof AvatarImageProps> {}

const props = defineProps<Props>()
</script>

<template>
  <AvatarImage v-bind="props" class="h-full w-full object-cover">
    <slot />
  </AvatarImage>
</template>

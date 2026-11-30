<script setup lang="ts">
import { reactiveOmit } from '@vueuse/core'
import { AlertDialogCancel } from 'reka-ui'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { AlertDialogCancelProps } from 'reka-ui'
import type { ButtonHTMLAttributes, HTMLAttributes } from 'vue'

interface Props extends AlertDialogCancelProps, /* @vue-ignore */ ButtonHTMLAttributes {
  class?: HTMLAttributes['class']
}

const props = defineProps<Props>()

const delegatedProps = reactiveOmit(props, 'class')
</script>

<template>
  <AlertDialogCancel
    v-bind="delegatedProps"
    :class="cn(buttonVariants({ variant: 'outline' }), 'mt-2 sm:mt-0', props.class)"
  >
    <slot />
  </AlertDialogCancel>
</template>

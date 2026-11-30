<script lang="ts" setup>
import { Slot } from 'reka-ui'
import { useFormField } from '@/components/ui/form/useFormField'

const { error, formItemId, formDescriptionId, formMessageId } = useFormField()
</script>

<template>
  <Slot
    v-bind="{
      id: formItemId,
      'aria-describedby': !error ? `${formDescriptionId}` : `${formDescriptionId} ${formMessageId}`,
      'aria-invalid': !!error,
    }"
  >
    <slot />
  </Slot>
</template>

<script setup lang="ts">
import { useDialog } from '@/components/dialog/composables/use-dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

const dialog = useDialog()
</script>

<template>
  <AlertDialog v-model:open="dialog.isOpen">
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle class="text-center w-full">
          {{ dialog.dialogState?.title }}
        </AlertDialogTitle>
        <div
          v-if="dialog.dialogState?.description"
          class="text-muted-foreground text-sm whitespace-pre-line"
        >
          {{ dialog.dialogState.description }}
        </div>
        <component
          :is="dialog.dialogState.customContent"
          v-if="dialog.dialogState?.customContent"
          class="mb-2"
        />
      </AlertDialogHeader>
      <component :is="dialog.dialogState.component" v-if="dialog.dialogState?.component" />
      <AlertDialogFooter v-if="!dialog.dialogState?.component">
        <AlertDialogCancel @click="dialog.dialogState?.onCancel?.()"> Отменить </AlertDialogCancel>
        <AlertDialogAction @click="dialog.submitDialog"> Подтвердить </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>

<script setup lang="ts">
import { Loader2 } from '@lucide/vue'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { buttonVariants } from '@/components/ui/button'
import { useConfirmDialog } from '@/stores/use-confirm-dialog'

const dialog = useConfirmDialog()

function handleOpenChange(open: boolean) {
  if (!open) dialog.closeConfirm()
}
</script>

<template>
  <AlertDialog :open="dialog.isOpen" @update:open="handleOpenChange">
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle class="w-full text-center">
          {{ dialog.dialogState?.title }}
        </AlertDialogTitle>
        <AlertDialogDescription v-if="dialog.dialogState?.description" class="whitespace-pre-line">
          {{ dialog.dialogState.description }}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel :disabled="dialog.isPending" @click.prevent="dialog.closeConfirm()">
          {{ dialog.dialogState?.cancelLabel ?? 'Отменить' }}
        </AlertDialogCancel>
        <AlertDialogAction
          :disabled="dialog.isPending"
          :class="
            dialog.dialogState?.destructive ? buttonVariants({ variant: 'destructive' }) : undefined
          "
          @click.prevent="dialog.confirm()"
        >
          <Loader2 v-if="dialog.isPending" class="size-4 animate-spin" />
          {{ dialog.dialogState?.confirmLabel ?? 'Подтвердить' }}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>

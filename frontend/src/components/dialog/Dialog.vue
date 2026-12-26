<script setup lang="ts">
import { Loader2 } from '@lucide/vue'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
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
        <AlertDialogCancel :disabled="dialog.isPending">
          {{ dialog.dialogState?.cancelLabel ?? 'Отменить' }}
        </AlertDialogCancel>
        <Button
          :variant="dialog.dialogState?.destructive ? 'destructive' : 'default'"
          :disabled="dialog.isPending"
          @click="dialog.confirm()"
        >
          <Loader2 v-if="dialog.isPending" class="size-4 animate-spin" />
          {{ dialog.dialogState?.confirmLabel ?? 'Подтвердить' }}
        </Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>

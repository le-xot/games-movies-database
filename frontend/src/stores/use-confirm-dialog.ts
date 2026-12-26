import { acceptHMRUpdate, defineStore } from 'pinia'
import { ref } from 'vue'

export interface ConfirmDialogState {
  title: string
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  destructive?: boolean
  onConfirm: () => void | Promise<void>
  onCancel?: () => void
}

export const useConfirmDialog = defineStore('global/confirm-dialog', () => {
  const isOpen = ref(false)
  const isPending = ref(false)
  const dialogState = ref<ConfirmDialogState | null>(null)

  function openConfirm(state: ConfirmDialogState) {
    dialogState.value = state
    isOpen.value = true
  }

  async function confirm() {
    const current = dialogState.value
    if (!current || isPending.value) return

    isPending.value = true
    try {
      await current.onConfirm()
      if (dialogState.value === current) {
        isOpen.value = false
        dialogState.value = null
      }
    } catch (err) {
      console.error('Confirm dialog action failed:', err)
    } finally {
      isPending.value = false
    }
  }

  function closeConfirm() {
    if (isPending.value) return
    const onCancel = dialogState.value?.onCancel
    isOpen.value = false
    dialogState.value = null
    onCancel?.()
  }

  return {
    isOpen,
    isPending,
    dialogState,
    openConfirm,
    confirm,
    closeConfirm,
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useConfirmDialog, import.meta.hot))
}

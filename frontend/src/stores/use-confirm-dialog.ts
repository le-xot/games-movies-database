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
  let activeSession = 0

  function openConfirm(state: ConfirmDialogState) {
    activeSession += 1
    isPending.value = false
    dialogState.value = state
    isOpen.value = true
  }

  async function confirm() {
    if (!isOpen.value || isPending.value || !dialogState.value) return
    const current = dialogState.value
    const session = activeSession

    isPending.value = true
    try {
      await current.onConfirm()
      if (activeSession === session) {
        isOpen.value = false
      }
    } catch (err) {
      console.error('Confirm dialog action failed:', err)
    } finally {
      if (activeSession === session) {
        isPending.value = false
      }
    }
  }

  function closeConfirm() {
    if (!isOpen.value || isPending.value) return
    const onCancel = dialogState.value?.onCancel
    isOpen.value = false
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

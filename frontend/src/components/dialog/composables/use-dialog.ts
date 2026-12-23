import { defineStore } from 'pinia'
import { markRaw, ref } from 'vue'
import type { Component } from 'vue'

export interface DialogState<T extends Component = Component> {
  title: string
  description?: string
  customContent?: Component
  onSubmit: (formData?: unknown) => void | Promise<void>
  onCancel?: () => void
  component?: T
}

export const useDialog = defineStore('dialog', () => {
  const isOpen = ref(false)
  const dialogState = ref<DialogState | null>(null)

  function openDialog<T extends Component>(state: DialogState<T>) {
    isOpen.value = true
    dialogState.value = {
      ...state,
      component: state.component ? markRaw(state.component) : undefined,
      customContent: state.customContent ? markRaw(state.customContent) : undefined,
    } as DialogState
  }

  function submitDialog(formData?: unknown) {
    if (!dialogState.value) return
    const { onSubmit } = dialogState.value
    isOpen.value = false
    dialogState.value = null
    void (async () => {
      await onSubmit(formData)
    })().catch((err) => {
      console.error('Dialog submit failed:', err)
    })
  }

  function closeDialog() {
    isOpen.value = false
    dialogState.value = null
  }

  return {
    isOpen,
    dialogState,
    openDialog,
    submitDialog,
    closeDialog,
  }
})

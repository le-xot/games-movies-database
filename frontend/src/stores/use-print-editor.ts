import { acceptHMRUpdate, defineStore } from 'pinia'
import { ref } from 'vue'
import type { PrintFolderDto, PrintItemDto } from '@/lib/api'

export type PrintEditorChange =
  | { seq: number; kind: 'created'; print: PrintItemDto }
  | { seq: number; kind: 'updated'; print: PrintItemDto }
  | { seq: number; kind: 'deleted'; id: string }

export const usePrintEditor = defineStore('prints/print-editor', () => {
  const isOpen = ref(false)
  const mode = ref<'create' | 'edit'>('edit')
  const print = ref<PrintItemDto | null>(null)
  const defaultFolderId = ref<string | null>(null)
  const lastChange = ref<PrintEditorChange | null>(null)

  const folderDialogOpen = ref(false)
  const editingFolder = ref<PrintFolderDto | null>(null)
  const folderDialogParentId = ref<string | null>(null)

  let seq = 0

  function openCreate(folderId: string | null = null) {
    mode.value = 'create'
    print.value = null
    defaultFolderId.value = folderId
    isOpen.value = true
  }

  function openEdit(item: PrintItemDto) {
    mode.value = 'edit'
    print.value = item
    defaultFolderId.value = item.folderId
    isOpen.value = true
  }

  function close() {
    isOpen.value = false
  }

  function syncPrint(updated: PrintItemDto, changeKind: 'created' | 'updated' = 'updated') {
    if (print.value?.id === updated.id || changeKind === 'created') {
      print.value = updated
    }
    seq += 1
    lastChange.value = { seq, kind: changeKind, print: updated }
  }

  function notifyDeleted(id: string) {
    if (print.value?.id === id) {
      isOpen.value = false
      print.value = null
    }
    seq += 1
    lastChange.value = { seq, kind: 'deleted', id }
  }

  function openCreateFolder(parentId: string | null = null) {
    editingFolder.value = null
    folderDialogParentId.value = parentId
    folderDialogOpen.value = true
  }

  function openEditFolder(folder: PrintFolderDto) {
    editingFolder.value = folder
    folderDialogParentId.value = folder.parentId
    folderDialogOpen.value = true
  }

  function closeFolderDialog() {
    folderDialogOpen.value = false
  }

  return {
    isOpen,
    mode,
    print,
    defaultFolderId,
    lastChange,
    folderDialogOpen,
    editingFolder,
    folderDialogParentId,
    openCreate,
    openEdit,
    close,
    syncPrint,
    notifyDeleted,
    openCreateFolder,
    openEditFolder,
    closeFolderDialog,
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(usePrintEditor, import.meta.hot))
}

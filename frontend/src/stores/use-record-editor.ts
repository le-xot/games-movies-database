import { acceptHMRUpdate, defineStore } from 'pinia'
import { ref } from 'vue'
import type { RecordEntity } from '@/lib/api'

export type RecordEditorChange =
  | { seq: number; kind: 'updated'; record: RecordEntity }
  | { seq: number; kind: 'deleted'; id: number }

export const useRecordEditor = defineStore('studio/record-editor', () => {
  const isOpen = ref(false)
  const record = ref<RecordEntity | null>(null)
  const lastChange = ref<RecordEditorChange | null>(null)
  let seq = 0

  function open(item: RecordEntity) {
    record.value = item
    isOpen.value = true
  }

  function close() {
    isOpen.value = false
  }

  function syncRecord(updated: RecordEntity) {
    if (record.value?.id === updated.id) {
      record.value = updated
    }
    seq += 1
    lastChange.value = { seq, kind: 'updated', record: updated }
  }

  function notifyDeleted(id: number) {
    if (record.value?.id === id) {
      isOpen.value = false
      record.value = null
    }
    seq += 1
    lastChange.value = { seq, kind: 'deleted', id }
  }

  return {
    isOpen,
    record,
    lastChange,
    open,
    close,
    syncRecord,
    notifyDeleted,
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useRecordEditor, import.meta.hot))
}

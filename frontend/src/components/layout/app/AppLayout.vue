<script setup lang="ts">
import { defineAsyncComponent, onMounted } from 'vue'
import AppBody from '@/components/layout/app/AppBody.vue'
import AppSidebar from '@/components/layout/app/AppSidebar.vue'
import AppTopBar from '@/components/layout/app/AppTopBar.vue'
import { useLazyMount } from '@/composables/use-lazy-mount'
import { ACCOUNT_DIALOG_ON_LOAD_KEY, useAccountDialog } from '@/stores/use-account-dialog'
import { ACCOUNT_MERGE_ON_LOAD_KEY, useAccountMergeDialog } from '@/stores/use-account-merge-dialog'
import { useConfirmDialog } from '@/stores/use-confirm-dialog'
import { useLoginDialog } from '@/stores/use-login-dialog'
import { usePrintEditor } from '@/stores/use-print-editor'
import { useRecordEditor } from '@/stores/use-record-editor'

const Dialog = defineAsyncComponent(() => import('@/components/dialog/Dialog.vue'))
const LoginDialog = defineAsyncComponent(() => import('@/components/form/LoginDialog.vue'))
const AccountDialog = defineAsyncComponent(() => import('@/components/account/AccountDialog.vue'))
const AccountMergeDialog = defineAsyncComponent(
  () => import('@/components/account/AccountMergeDialog.vue'),
)
const RecordEditSheet = defineAsyncComponent(
  () => import('@/components/studio/RecordEditSheet.vue'),
)
const PrintEditSheet = defineAsyncComponent(() => import('@/components/prints/PrintEditSheet.vue'))
const PrintFolderDialog = defineAsyncComponent(
  () => import('@/components/prints/PrintFolderDialog.vue'),
)

const dialog = useConfirmDialog()
const loginDialog = useLoginDialog()
const accountDialog = useAccountDialog()
const accountMergeDialog = useAccountMergeDialog()
const recordEditor = useRecordEditor()
const printEditor = usePrintEditor()

const dialogMounted = useLazyMount(() => dialog.isOpen)
const loginMounted = useLazyMount(() => loginDialog.isOpen)
const accountMounted = useLazyMount(() => accountDialog.isOpen)
const accountMergeMounted = useLazyMount(() => accountMergeDialog.isOpen)
const recordEditorMounted = useLazyMount(() => recordEditor.isOpen)
const printEditorMounted = useLazyMount(() => printEditor.isOpen)
const printFolderDialogMounted = useLazyMount(() => printEditor.folderDialogOpen)

onMounted(() => {
  if (sessionStorage.getItem(ACCOUNT_MERGE_ON_LOAD_KEY) === '1') {
    sessionStorage.removeItem(ACCOUNT_MERGE_ON_LOAD_KEY)
    sessionStorage.removeItem(ACCOUNT_DIALOG_ON_LOAD_KEY)
    accountMergeDialog.open()
    return
  }

  if (sessionStorage.getItem(ACCOUNT_DIALOG_ON_LOAD_KEY) === '1') {
    sessionStorage.removeItem(ACCOUNT_DIALOG_ON_LOAD_KEY)
    accountDialog.open()
  }
})
</script>

<template>
  <div class="app-layout">
    <Dialog v-if="dialogMounted" />
    <LoginDialog v-if="loginMounted" />
    <AccountDialog v-if="accountMounted" />
    <AccountMergeDialog v-if="accountMergeMounted" />
    <RecordEditSheet v-if="recordEditorMounted" />
    <PrintEditSheet v-if="printEditorMounted" />
    <PrintFolderDialog v-if="printFolderDialogMounted" />
    <AppTopBar />
    <div class="app-workspace">
      <AppSidebar />
      <AppBody />
    </div>
  </div>
</template>

<style scoped>
.app-layout {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}

.app-workspace {
  display: flex;
  flex: 1;
  min-height: 0;
  min-width: 0;
}
</style>

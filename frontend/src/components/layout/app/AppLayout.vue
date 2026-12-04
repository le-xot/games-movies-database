<script setup lang="ts">
import { AccountDialog } from '@/components/account'
import Dialog from '@/components/dialog/Dialog.vue'
import { LoginDialog } from '@/components/form'
import AppBody from '@/components/layout/app/AppBody.vue'
import AppSidebar from '@/components/layout/app/AppSidebar.vue'
import AppTopBar from '@/components/layout/app/AppTopBar.vue'
import RecordEditSheet from '@/components/studio/RecordEditSheet.vue'
</script>

<template>
  <div class="app-layout">
    <Dialog />
    <LoginDialog />
    <AccountDialog />
    <RecordEditSheet />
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

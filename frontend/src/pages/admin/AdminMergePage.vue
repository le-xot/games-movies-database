<script setup lang="ts">
import { onMounted } from 'vue'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import { Skeleton } from '@/components/ui/skeleton'
import MergeAccountsPanel from '@/pages/admin/components/MergeAccountsPanel.vue'
import { useAdminUsers } from '@/pages/admin/composables/use-admin-users'

const { users, accounts, isLoading, error, fetchUsers } = useAdminUsers()

onMounted(async () => {
  await fetchUsers()
})
</script>

<template>
  <div class="flex flex-col gap-6">
    <header class="flex flex-col gap-1">
      <h1 class="text-2xl font-semibold tracking-tight">Склейка аккаунтов</h1>
      <p class="text-sm text-muted-foreground">
        Выберите основной аккаунт (останется) и поглощаемый (будет удалён, его привязки и данные
        перейдут к основному).
      </p>
    </header>

    <div v-if="isLoading" class="grid gap-4 lg:grid-cols-2">
      <Skeleton class="h-40 w-full rounded-xl" />
      <Skeleton class="h-40 w-full rounded-xl" />
    </div>

    <ErrorRetry v-else-if="error" variant="block" :message="error" @retry="fetchUsers()" />

    <MergeAccountsPanel v-else :users="users" :accounts="accounts" @merged="fetchUsers" />
  </div>
</template>

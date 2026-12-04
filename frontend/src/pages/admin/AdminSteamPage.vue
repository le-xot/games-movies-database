<script setup lang="ts">
import SteamSyncPanel from '@/pages/admin/components/SteamSyncPanel.vue'
</script>

<template>
  <div class="flex flex-col gap-6">
    <header class="flex flex-col gap-1">
      <h1 class="text-2xl font-semibold tracking-tight">Steam Sync</h1>
      <p class="text-sm text-muted-foreground">
        Загрузка библиотеки Steam и массовый импорт игр в Кладовку.
      </p>
    </header>

    <SteamSyncPanel />
  </div>
</template>

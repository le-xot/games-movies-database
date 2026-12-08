<script setup lang="ts">
import { ref } from 'vue'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import { Skeleton } from '@/components/ui/skeleton'
import Poe2ActSplits from '@/pages/poe2/components/Poe2ActSplits.vue'
import Poe2EditDialog from '@/pages/poe2/components/Poe2EditDialog.vue'
import Poe2Graveyard from '@/pages/poe2/components/Poe2Graveyard.vue'
import Poe2HeroCard from '@/pages/poe2/components/Poe2HeroCard.vue'
import Poe2LevelChart from '@/pages/poe2/components/Poe2LevelChart.vue'
import Poe2Timeline from '@/pages/poe2/components/Poe2Timeline.vue'
import { usePoe2Overview } from '@/pages/poe2/composables/use-poe2-overview'
import { useUser } from '@/stores/use-user'
import type { Poe2ProfilePatchDTO } from '@/lib/api'

const userStore = useUser()
const isEditOpen = ref(false)

const {
  overview,
  isInitialLoading,
  error,
  refetch,
  isSaving,
  isResetting,
  actionError,
  saveProfile,
  resetEvents,
} = usePoe2Overview()

async function handleSave(patch: Poe2ProfilePatchDTO) {
  const ok = await saveProfile(patch)
  if (ok) isEditOpen.value = false
}

async function handleReset() {
  const ok = await resetEvents()
  if (ok) isEditOpen.value = false
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <header class="flex flex-col gap-1">
      <h1 class="text-2xl font-semibold tracking-tight">Path of Exile 2</h1>
      <p class="text-sm text-muted-foreground">
        Личный трекер залёта в 1.0: всё подтягивается автоматически из лога игры в реальном времени.
      </p>
    </header>

    <ErrorRetry
      v-if="error && !overview"
      message="Не удалось загрузить данные PoE 2"
      @retry="refetch"
    />

    <div v-else-if="isInitialLoading || !overview" class="flex flex-col gap-6">
      <Skeleton class="h-56 w-full rounded-xl" aria-hidden="true" />
      <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
        <Skeleton v-for="n in 7" :key="n" class="h-24 w-full rounded-lg" aria-hidden="true" />
      </div>
      <Skeleton class="h-52 w-full rounded-xl" aria-hidden="true" />
      <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Skeleton class="h-64 w-full rounded-xl" aria-hidden="true" />
        <Skeleton class="h-64 w-full rounded-xl" aria-hidden="true" />
      </div>
    </div>

    <template v-else>
      <Poe2HeroCard
        :overview="overview"
        :is-admin="userStore.isRealAdmin"
        @edit="isEditOpen = true"
      />

      <Poe2ActSplits :act-splits="overview.actSplits" :endgame-split="overview.endgameSplit" />

      <Poe2LevelChart :level-history="overview.levelHistory" />

      <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Poe2Graveyard
          :deaths="overview.deaths"
          :death-count="overview.stats.deathCount"
          :deadliest-zone="overview.stats.deadliestZone"
        />
        <Poe2Timeline :events="overview.recentEvents" />
      </div>

      <Poe2EditDialog
        v-if="userStore.isRealAdmin"
        v-model:open="isEditOpen"
        :profile="overview.profile"
        :is-saving="isSaving"
        :is-resetting="isResetting"
        :error="actionError"
        @save="handleSave"
        @reset="handleReset"
      />
    </template>
  </div>
</template>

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
  clearActionError,
  saveProfile,
  resetEvents,
} = usePoe2Overview()

function handleDialogOpenChange(open: boolean) {
  isEditOpen.value = open
  clearActionError()
}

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
    <ErrorRetry
      v-if="error && !overview && !isInitialLoading"
      message="Не удалось загрузить данные PoE 2"
      @retry="refetch"
    />

    <div v-else-if="isInitialLoading || !overview" class="flex flex-col gap-6">
      <div class="flex flex-col gap-4 border-b border-border pb-6">
        <Skeleton class="h-8 w-64" aria-hidden="true" />
        <Skeleton class="h-12 w-80" aria-hidden="true" />
      </div>
      <div class="flex flex-col gap-3 border-b border-border pb-6">
        <Skeleton class="h-4 w-36" aria-hidden="true" />
        <Skeleton class="h-2 w-full" aria-hidden="true" />
        <div class="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-7">
          <Skeleton v-for="n in 7" :key="n" class="h-9 w-full" aria-hidden="true" />
        </div>
      </div>
      <div class="flex flex-col gap-3 border-b border-border pb-6">
        <Skeleton class="h-4 w-28" aria-hidden="true" />
        <Skeleton class="h-40 w-full" aria-hidden="true" />
      </div>
      <div class="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <Skeleton class="h-48 w-full" aria-hidden="true" />
        <Skeleton class="h-48 w-full" aria-hidden="true" />
      </div>
    </div>

    <template v-else>
      <Poe2HeroCard
        :overview="overview"
        :is-admin="userStore.isRealAdmin"
        @edit="handleDialogOpenChange(true)"
      />

      <Poe2ActSplits :act-splits="overview.actSplits" :endgame-split="overview.endgameSplit" />

      <Poe2LevelChart :level-history="overview.levelHistory" />

      <div class="grid grid-cols-1 gap-8 lg:grid-cols-2 lg:gap-10">
        <Poe2Graveyard
          :deaths="overview.deaths"
          :death-count="overview.stats.deathCount"
          :deadliest-zone="overview.stats.deadliestZone"
        />
        <Poe2Timeline :events="overview.recentEvents" />
      </div>

      <Poe2EditDialog
        v-if="userStore.isRealAdmin"
        :open="isEditOpen"
        :profile="overview.profile"
        :is-saving="isSaving"
        :is-resetting="isResetting"
        :error="actionError"
        @update:open="handleDialogOpenChange"
        @save="handleSave"
        @reset="handleReset"
      />
    </template>
  </div>
</template>

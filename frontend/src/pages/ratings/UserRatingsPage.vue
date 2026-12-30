<script setup lang="ts">
import { Star } from '@lucide/vue'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import DataCards from '@/components/media/DataCards.vue'
import FilterGrade from '@/components/media/FilterGrade.vue'
import { Skeleton } from '@/components/ui/skeleton'
import { useUserRatings } from '@/pages/ratings/composables/use-user-ratings'

const {
  isMine,
  items,
  total,
  gradeFilter,
  isLoading,
  isLoadingNext,
  hasNextPage,
  error,
  profileLogin,
  setGradeFilter,
  loadNextPage,
  refetch,
} = useUserRatings()
</script>

<template>
  <div class="flex flex-col gap-5">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-baseline gap-2.5">
        <h1 class="text-foreground text-2xl font-semibold tracking-tight">
          {{
            isMine ? 'Мои оценки' : profileLogin ? `Оценки ${profileLogin}` : 'Оценки пользователя'
          }}
        </h1>
        <Skeleton v-if="isLoading && items.length === 0" class="h-4 w-12" aria-hidden="true" />
        <span v-else-if="!error" class="text-muted-foreground text-sm tabular-nums">
          {{ total }}
        </span>
      </div>
      <FilterGrade :value="gradeFilter" @update="setGradeFilter" />
    </header>

    <ErrorRetry v-if="error" variant="block" :message="error" @retry="refetch()" />

    <div
      v-else-if="!isLoading && total === 0 && !gradeFilter?.length"
      class="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] px-6 py-16 text-center"
    >
      <div
        class="text-muted-foreground flex size-11 items-center justify-center rounded-full border border-white/10 bg-white/[0.04]"
      >
        <Star class="size-5" aria-hidden="true" />
      </div>
      <div class="flex flex-col gap-1">
        <p class="text-foreground text-sm font-medium">
          {{ isMine ? 'Ты пока ничего не оценил' : 'У пользователя пока нет оценок' }}
        </p>
        <p class="text-muted-foreground text-xs">
          {{
            isMine
              ? 'Ставь оценки играм, фильмам и сериалам в каталоге — они появятся здесь'
              : 'Когда появятся оценки записей в каталоге, они отобразятся здесь'
          }}
        </p>
      </div>
    </div>

    <template v-else>
      <DataCards
        :items="items"
        :is-loading="isLoading && items.length === 0"
        :is-loading-next="isLoadingNext"
        :has-next-page="hasNextPage"
        :has-episode-column="true"
        :suppress-empty-state="!!error"
        :has-active-filters="Boolean(gradeFilter?.length)"
        @load-more="loadNextPage"
        @reset-filters="setGradeFilter(null)"
      />
    </template>
  </div>
</template>

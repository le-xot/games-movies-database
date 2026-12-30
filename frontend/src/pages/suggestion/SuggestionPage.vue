<script setup lang="ts">
import { ArrowUpDown, EyeOff, HandPlatter, ListPlus } from '@lucide/vue'
import { useLocalStorage } from '@vueuse/core'
import { ref } from 'vue'
import { toast } from 'vue-sonner'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import SuggestionCard from '@/components/suggestion/SuggestionCard.vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useSuggestion } from '@/composables/use-suggestion'
import { STORAGE_KEYS } from '@/lib/storage-keys'
import SuggestionForm from '@/pages/suggestion/components/SuggestionForm.vue'
import SupportedServices from '@/pages/suggestion/components/SupportedServices.vue'
import { useLoginDialog } from '@/stores/use-login-dialog'
import { useNewRecords } from '@/stores/use-new-records'
import { useUser } from '@/stores/use-user'
import type { SuggestionSortBy } from '@/composables/suggestion-groups'

const suggestion = useSuggestion()
const user = useUser()
const loginDialog = useLoginDialog()
const isSuggestDialogOpen = ref(false)

function openSuggestionDialog() {
  isSuggestDialogOpen.value = true
}

function handleSuggestClick() {
  if (!user.isInitialized) return

  if (!user.isLoggedIn) {
    loginDialog.open()
    return
  }

  openSuggestionDialog()
}

const sortBy = useLocalStorage<SuggestionSortBy>(STORAGE_KEYS.suggestionSortBy, 'date')

function toggleSort() {
  sortBy.value = sortBy.value === 'date' ? 'likes' : 'date'
}

function handleMarkAllAsViewed() {
  if (!suggestion.suggestions?.length) return
  const newRecords = useNewRecords()
  suggestion.suggestions.forEach((record) => {
    newRecords.markRecordAsViewed(record.id)
  })
  toast('Успешно', {
    description: 'Все записи отмечены как просмотренные',
  })
}
</script>

<template>
  <div class="flex h-full flex-col gap-4">
    <ErrorRetry
      v-if="suggestion.error"
      message="Не удалось загрузить советы"
      @retry="suggestion.refetchSuggestions()"
    />

    <SuggestionCard :items="suggestion.suggestions || []" :sort-by="sortBy">
      <template #title>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-baseline gap-2.5">
            <h1 class="text-foreground text-2xl font-semibold tracking-tight">Советы</h1>
            <Skeleton
              v-if="suggestion.isLoading && !suggestion.suggestions"
              class="h-4 w-8"
              aria-hidden="true"
            />
            <span v-else class="text-muted-foreground text-sm tabular-nums">
              {{ suggestion.suggestions?.length ?? 0 }}
            </span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              class="size-9"
              title="Отметить все как просмотренные"
              aria-label="Отметить все как просмотренные"
              @click="handleMarkAllAsViewed"
            >
              <EyeOff class="size-4" aria-hidden="true" />
            </Button>
            <Button
              variant="secondary"
              size="sm"
              class="h-9 gap-1.5 px-3"
              :title="sortBy === 'date' ? 'Сортировка по дате' : 'Сортировка по лайкам'"
              @click="toggleSort"
            >
              <ArrowUpDown class="size-4" />
              <span>{{ sortBy === 'date' ? 'Дата' : 'Лайки' }}</span>
            </Button>
            <Button size="sm" class="h-9 px-3" @click="handleSuggestClick">
              <Skeleton v-if="!user.isInitialized" class="h-4 w-24" aria-hidden="true" />
              <span v-else-if="user.isLoggedIn" class="flex items-center gap-1.5">
                <ListPlus class="size-4" />
                <span>Посоветовать</span>
              </span>
              <span v-else class="flex items-center gap-1.5">
                <ListPlus class="size-4" />
                <span class="hidden sm:inline">Войти, чтобы посоветовать</span>
                <span class="sm:hidden">Войти</span>
              </span>
            </Button>
          </div>
        </div>
      </template>
    </SuggestionCard>

    <div
      v-if="suggestion.isLoading && !suggestion.suggestions"
      aria-busy="true"
      class="grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-3"
    >
      <div
        v-for="n in 6"
        :key="n"
        class="flex overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.025]"
      >
        <Skeleton class="aspect-[2/3] w-24 shrink-0 rounded-none sm:w-28" />
        <div class="flex min-w-0 flex-1 flex-col justify-between gap-2 p-3 sm:p-3.5">
          <div class="flex flex-col gap-1.5">
            <Skeleton class="h-5 w-4/5" />
            <Skeleton class="h-3.5 w-1/2" />
          </div>
          <div class="flex items-center justify-between gap-2 pt-1">
            <div class="flex items-center gap-2">
              <Skeleton class="size-6 rounded-full" />
              <Skeleton class="h-3.5 w-20" />
            </div>
            <Skeleton class="h-7 w-12 rounded-full" />
          </div>
        </div>
      </div>
    </div>

    <div
      v-else-if="
        !(suggestion.isLoading && !suggestion.suggestions) &&
        !suggestion.error &&
        (suggestion.suggestions?.length ?? 0) === 0
      "
      class="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] px-6 py-16 text-center"
    >
      <div
        class="text-muted-foreground flex size-11 items-center justify-center rounded-full border border-white/10 bg-white/[0.04]"
      >
        <HandPlatter class="size-5" aria-hidden="true" />
      </div>
      <div class="flex flex-col gap-1">
        <p class="text-foreground text-sm font-medium">Пока советов нет</p>
        <p class="text-muted-foreground text-xs">
          Предложи игру, фильм, сериал или аниме — оно появится здесь
        </p>
      </div>
      <Button size="sm" class="mt-1 h-9 px-3" @click="handleSuggestClick">
        <Skeleton v-if="!user.isInitialized" class="h-4 w-32" aria-hidden="true" />
        <span v-else-if="user.isLoggedIn" class="flex items-center gap-1.5">
          <ListPlus class="size-4" />
          <span>Посоветовать</span>
        </span>
        <span v-else>Войти, чтобы посоветовать</span>
      </Button>
    </div>

    <Dialog v-model:open="isSuggestDialogOpen">
      <DialogContent>
        <DialogHeader>
          <DialogTitle class="w-full text-center">Поддерживаемые сервисы</DialogTitle>
        </DialogHeader>
        <SupportedServices class="mb-2" />
        <SuggestionForm :open="isSuggestDialogOpen" @close="isSuggestDialogOpen = false" />
      </DialogContent>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import { ArrowUpDown, Loader2 } from '@lucide/vue'
import { useLocalStorage } from '@vueuse/core'
import { ref } from 'vue'
import { toast } from 'vue-sonner'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { LimitType, unwrap } from '@/lib/api'
import { STORAGE_KEYS } from '@/lib/storage-keys'
import SuggestionCard from '@/pages/suggestion/components/SuggestionCard.vue'
import { useSuggestion } from '@/pages/suggestion/composables/use-suggestion'
import { useApi } from '@/stores/use-api'
import { parseApiError } from '@/utils/api-error'
import type { SuggestionSortBy } from '@/pages/suggestion/composables/suggestion-groups'

const suggestion = useSuggestion()
const api = useApi()

const sortBy = useLocalStorage<SuggestionSortBy>(STORAGE_KEYS.suggestionSortBy, 'date')
const limitQuantity = ref('3')
const isSavingLimit = ref(false)

function toggleSort() {
  sortBy.value = sortBy.value === 'date' ? 'likes' : 'date'
}

async function saveSuggestionLimit() {
  const quantity = Math.floor(Number(limitQuantity.value))
  if (!Number.isFinite(quantity) || quantity < 1) {
    toast.error('Укажи число больше 0')
    return
  }

  isSavingLimit.value = true
  try {
    const result = await unwrap(
      api.limits.post({
        name: LimitType.SUGGESTION,
        quantity,
      }),
    )
    toast('Лимит обновлён', {
      description: `Новый лимит предложек: ${result.quantity}`,
    })
  } catch (err) {
    toast.error('Не удалось сохранить лимит', {
      description: await parseApiError(err, 'Попробуй ещё раз'),
    })
  } finally {
    isSavingLimit.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <header class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div class="flex flex-col gap-1">
        <div class="flex items-baseline gap-2.5">
          <h1 class="text-2xl font-semibold tracking-tight">Разбор советов</h1>
          <Skeleton v-if="suggestion.isLoading" class="h-4 w-12" aria-hidden="true" />
          <span v-else class="text-sm text-muted-foreground">
            {{ suggestion.suggestions?.length ?? 0 }}
          </span>
        </div>
        <p class="text-sm text-muted-foreground">
          Одобрение предложек зрителей в каталог, отклонение и настройка лимита.
        </p>
      </div>

      <Button
        variant="secondary"
        size="sm"
        class="h-9 gap-2 self-start sm:self-auto"
        :title="sortBy === 'date' ? 'Сортировка по дате' : 'Сортировка по лайкам'"
        @click="toggleSort"
      >
        <ArrowUpDown class="size-4" />
        <span>{{ sortBy === 'date' ? 'По дате' : 'По лайкам' }}</span>
      </Button>
    </header>

    <Card>
      <CardContent class="flex flex-col gap-3 pt-6 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex flex-col gap-0.5">
          <span class="text-sm font-medium">Лимит предложек</span>
          <span class="text-xs text-muted-foreground">
            Сколько активных советов доступно зрителям
          </span>
        </div>
        <div class="flex items-center gap-2">
          <Input
            v-model="limitQuantity"
            type="number"
            min="1"
            max="50"
            aria-label="Лимит предложек"
            class="w-24"
          />
          <Button variant="outline" :disabled="isSavingLimit" @click="saveSuggestionLimit">
            <Loader2 v-if="isSavingLimit" class="mr-2 size-4 animate-spin" />
            <span>Сохранить</span>
          </Button>
        </div>
      </CardContent>
    </Card>

    <ErrorRetry
      v-if="suggestion.error"
      variant="block"
      message="Не удалось загрузить советы"
      @retry="suggestion.refetchSuggestions()"
    />

    <SuggestionCard
      v-else-if="(suggestion.suggestions?.length ?? 0) > 0"
      :items="suggestion.suggestions || []"
      :sort-by="sortBy"
      editable
    />

    <div v-else-if="!suggestion.isLoading" class="py-16 text-center text-muted-foreground">
      Входящих советов пока нет
    </div>
  </div>
</template>

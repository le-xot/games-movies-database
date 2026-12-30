<script setup lang="ts">
import { ArrowUpDown, Inbox, Loader2 } from '@lucide/vue'
import { useQuery, useQueryCache } from '@pinia/colada'
import { useLocalStorage } from '@vueuse/core'
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import SuggestionCard from '@/components/suggestion/SuggestionCard.vue'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { LIMITS_QUERY_KEY, SUGGESTION_RULES_QUERY_KEY } from '@/composables/query-keys'
import { useSuggestion } from '@/composables/use-suggestion'
import {
  LimitType,
  unwrap,
  type LimitEntity,
  type RecordGenre,
  type SuggestionRuleEntity,
} from '@/lib/api'
import { GENRES } from '@/lib/genre-registry'
import { STORAGE_KEYS } from '@/lib/storage-keys'
import { useApi } from '@/stores/use-api'
import { parseApiError } from '@/utils/api-error'
import type { SuggestionSortBy } from '@/composables/suggestion-groups'

const suggestion = useSuggestion()
const api = useApi()
const queryCache = useQueryCache()

const sortBy = useLocalStorage<SuggestionSortBy>(STORAGE_KEYS.suggestionSortBy, 'date')
const limitQuantity = ref('')
const isSavingLimit = ref(false)
const togglingGenres = ref<Set<RecordGenre>>(new Set())

const {
  data: limitsData,
  isLoading: isLoadingLimit,
  error: limitError,
  refetch: refetchLimits,
} = useQuery<LimitEntity[]>({
  key: [LIMITS_QUERY_KEY],
  placeholderData: (previous) => previous,
  query: () => unwrap(api.limits.get()),
})

const {
  data: rulesData,
  isLoading: isLoadingRules,
  error: rulesError,
  refetch: refetchRules,
} = useQuery<SuggestionRuleEntity[]>({
  key: [SUGGESTION_RULES_QUERY_KEY],
  placeholderData: (previous) => previous,
  query: () => unwrap(api.suggestions.rules.get()),
})

const ruleByGenre = computed(
  () => new Map((rulesData.value ?? []).map((rule) => [rule.genre, rule.permission])),
)

function isGenreAllowed(genre: RecordGenre): boolean {
  return ruleByGenre.value.get(genre) ?? true
}

async function toggleGenreRule(genre: RecordGenre) {
  if (togglingGenres.value.has(genre)) return
  const nextPermission = !isGenreAllowed(genre)
  const pending = new Set(togglingGenres.value)
  pending.add(genre)
  togglingGenres.value = pending
  try {
    const updated = await unwrap(api.suggestions.rules.patch({ genre, permission: nextPermission }))
    queryCache.setQueryData<SuggestionRuleEntity[]>([SUGGESTION_RULES_QUERY_KEY], (previous) => {
      if (!previous) return [updated]
      const exists = previous.some((item) => item.genre === updated.genre)
      return exists
        ? previous.map((item) => (item.genre === updated.genre ? updated : item))
        : [...previous, updated]
    })
  } catch (err) {
    toast.error('Не удалось обновить правило', {
      description: await parseApiError(err, 'Попробуй ещё раз'),
    })
  } finally {
    const next = new Set(togglingGenres.value)
    next.delete(genre)
    togglingGenres.value = next
  }
}

const savedLimit = computed(
  () => limitsData.value?.find((item) => item.name === LimitType.SUGGESTION)?.quantity ?? null,
)

const isLimitUnchanged = computed(
  () =>
    savedLimit.value !== null && String(limitQuantity.value).trim() === String(savedLimit.value),
)

watch(
  savedLimit,
  (quantity) => {
    if (quantity !== null) {
      limitQuantity.value = String(quantity)
    }
  },
  { immediate: true },
)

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
    limitQuantity.value = String(result.quantity)
    queryCache.setQueryData<LimitEntity[]>([LIMITS_QUERY_KEY], (previous) => {
      if (!previous) return [result]
      const exists = previous.some((item) => item.name === result.name)
      return exists
        ? previous.map((item) => (item.name === result.name ? result : item))
        : [...previous, result]
    })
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
          <Skeleton
            v-if="suggestion.isLoading && !suggestion.suggestions"
            class="h-4 w-12"
            aria-hidden="true"
          />
          <span v-else class="text-muted-foreground text-sm tabular-nums">
            {{ suggestion.suggestions?.length ?? 0 }}
          </span>
        </div>
        <p class="text-muted-foreground text-sm">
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

    <Card class="border-white/[0.08] bg-white/[0.025] shadow-none">
      <CardContent class="flex flex-col gap-5 pt-6">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex flex-col gap-0.5">
            <span class="text-sm font-medium">Лимит предложек</span>
            <span class="text-muted-foreground text-xs">
              Сколько активных советов доступно зрителям
            </span>
          </div>
          <div v-if="isLoadingLimit && savedLimit === null" class="flex items-center gap-2">
            <Skeleton class="h-9 w-24" aria-hidden="true" />
            <Skeleton class="h-9 w-24" aria-hidden="true" />
          </div>
          <ErrorRetry
            v-else-if="limitError && savedLimit === null"
            variant="bar"
            message="Не удалось загрузить лимит"
            @retry="refetchLimits()"
          />
          <form
            v-else
            class="flex items-center gap-2"
            novalidate
            @submit.prevent="saveSuggestionLimit"
          >
            <Input
              v-model="limitQuantity"
              type="number"
              min="1"
              step="1"
              placeholder="5"
              aria-label="Лимит предложек"
              class="h-9 w-24 border-white/[0.1] bg-white/[0.03] tabular-nums focus-visible:border-white/25"
              :disabled="isSavingLimit"
            />
            <Button type="submit" variant="outline" :disabled="isSavingLimit || isLimitUnchanged">
              <Loader2 v-if="isSavingLimit" class="mr-2 size-4 animate-spin" aria-hidden="true" />
              <span>Сохранить</span>
            </Button>
          </form>
        </div>

        <div class="flex flex-col gap-3 border-t border-white/[0.07] pt-4">
          <div class="flex flex-col gap-0.5">
            <span class="text-sm font-medium">Приём советов по категориям</span>
            <span class="text-muted-foreground text-xs">
              Отключает только предложки зрителей — добавление записей вручную и Steam Sync работают
              всегда
            </span>
          </div>
          <div v-if="isLoadingRules && !rulesData" class="flex flex-wrap gap-3">
            <Skeleton v-for="entry in GENRES" :key="entry.genre" class="h-9 w-36" />
          </div>
          <ErrorRetry
            v-else-if="rulesError && !rulesData"
            variant="bar"
            message="Не удалось загрузить правила"
            @retry="refetchRules()"
          />
          <div v-else class="flex flex-wrap gap-2.5">
            <label
              v-for="entry in GENRES"
              :key="entry.genre"
              :for="`suggestion-rule-${entry.genre}`"
              class="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 transition-colors hover:border-white/[0.14] hover:bg-white/[0.05]"
            >
              <component
                :is="entry.icon"
                class="text-muted-foreground size-4 shrink-0"
                aria-hidden="true"
              />
              <span class="text-sm select-none">{{ entry.label }}</span>
              <Switch
                :id="`suggestion-rule-${entry.genre}`"
                :model-value="isGenreAllowed(entry.genre)"
                :disabled="togglingGenres.has(entry.genre)"
                :aria-label="`Приём советов: ${entry.label}`"
                @update:model-value="toggleGenreRule(entry.genre)"
              />
            </label>
          </div>
        </div>
      </CardContent>
    </Card>

    <ErrorRetry
      v-if="suggestion.error && !suggestion.suggestions?.length"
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

    <div
      v-else-if="!(suggestion.isLoading && !suggestion.suggestions)"
      class="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] px-6 py-16 text-center"
    >
      <span
        class="flex size-11 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.04]"
      >
        <Inbox class="text-muted-foreground size-5" aria-hidden="true" />
      </span>
      <p class="text-muted-foreground text-sm">Входящих советов пока нет</p>
    </div>
  </div>
</template>

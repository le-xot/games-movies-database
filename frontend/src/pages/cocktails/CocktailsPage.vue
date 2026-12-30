<script setup lang="ts">
import { Lock, Martini, RotateCcw, Search, SearchX, X } from '@lucide/vue'
import { computed, ref } from 'vue'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { CocktailTier } from '@/lib/api'
import CocktailAddDialog from '@/pages/cocktails/components/CocktailAddDialog.vue'
import CocktailBarField from '@/pages/cocktails/components/CocktailBarField.vue'
import CocktailCard from '@/pages/cocktails/components/CocktailCard.vue'
import CocktailEmptyState from '@/pages/cocktails/components/CocktailEmptyState.vue'
import CocktailFilters from '@/pages/cocktails/components/CocktailFilters.vue'
import CocktailModeSwitch from '@/pages/cocktails/components/CocktailModeSwitch.vue'
import { filterMatches, searchMatches } from '@/pages/cocktails/composables/cocktail-filter'
import { useCocktailBar } from '@/pages/cocktails/composables/use-cocktail-bar'
import { useCocktailCatalog } from '@/pages/cocktails/composables/use-cocktail-catalog'
import {
  MATCH_MAX_MISSING,
  useCocktailMatch,
} from '@/pages/cocktails/composables/use-cocktail-match'
import { useLoginDialog } from '@/stores/use-login-dialog'
import { pluralRu } from '@/utils/plural-ru'
import type { MatchedCocktail } from '@/pages/cocktails/types'

const COCKTAIL_FORMS = ['коктейль', 'коктейля', 'коктейлей'] as const
const INGREDIENT_FORMS = ['ингредиент', 'ингредиента', 'ингредиентов'] as const

const loginDialog = useLoginDialog()

const query = ref('')
// По умолчанию — только то, что можно смешать прямо сейчас.
const maxMissing = ref(0)
// Необязательные строки («по желанию») по умолчанию не мешают показывать коктейль.
const strictExtras = ref(false)
const isAddDialogOpen = ref(false)

const {
  shelves,
  isInitialLoading: isCatalogLoading,
  error: catalogError,
  refetch: refetchCatalog,
} = useCocktailCatalog()

const {
  mode,
  ingredientIds,
  guestIngredientIds,
  canImportGuestBar,
  isSaving,
  saveError,
  barLoadError,
  canUseOwnBar,
  isBarInitialLoading,
  toggle: toggleIngredient,
  setAll,
  switchMode,
  reloadBar,
  retrySave,
  importGuestBar,
} = useCocktailBar()

const {
  cocktails,
  isInitialLoading: isMatchLoading,
  error: matchError,
  refetch: refetchMatch,
  submittedSearch,
  searchCocktails,
  isSearchInitialLoading,
  searchError,
  refetchSearch,
} = useCocktailMatch(() => ingredientIds.value, {
  enabled: computed(() => ingredientIds.value.length > 0),
  searchQuery: query,
})

const trimmedQuery = computed(() => query.value.trim())
const isSearching = computed(() => trimmedQuery.value !== '')
/** Первый ответ поиска ещё не пришёл: показываем скелетоны только если кэша ещё нет. */
const isSearchPending = computed(
  () =>
    isSearching.value &&
    (isSearchInitialLoading.value ||
      (submittedSearch.value === '' && searchCocktails.value.length === 0)),
)

function countPresentCore(cocktail: MatchedCocktail): number {
  let count = 0
  for (const ingredient of cocktail.ingredients) {
    if (ingredient.tier === CocktailTier.CORE && ingredient.present) count += 1
  }
  return count
}

/**
 * В режиме поиска источник другой: полная выдача с `maxMissing: 50`, фильтры
 * докупки и допов не применяются. При докупке `+1..+3` выше поднимаем рецепты,
 * где уже больше совпадающих базовых ингредиентов.
 */
const visibleCocktails = computed(() => {
  if (isSearching.value) {
    return searchMatches(searchCocktails.value, trimmedQuery.value)
  }

  const matched = filterMatches(cocktails.value, maxMissing.value, query.value, strictExtras.value)
  if (maxMissing.value === 0) return matched

  return [...matched].sort((a, b) => {
    if (a.missingCore.length !== b.missingCore.length) {
      return a.missingCore.length - b.missingCore.length
    }
    const presentDiff = countPresentCore(b) - countPresentCore(a)
    if (presentDiff !== 0) return presentDiff
    return a.name.localeCompare(b.name, 'ru')
  })
})

const ingredientNames = computed(() => {
  const names = new Map<string, string>()
  for (const shelf of shelves.value) {
    for (const ingredient of shelf.ingredients) names.set(ingredient.id, ingredient.name)
  }
  return names
})

const barChips = computed(() =>
  ingredientIds.value.map((id) => ({ id, name: ingredientNames.value.get(id) ?? id })),
)

const needsLogin = computed(() => mode.value === 'mine' && !canUseOwnBar.value)
const hasCatalogError = computed(() => Boolean(catalogError.value))
/** Ошибка того запроса, на котором сейчас держится выдача. */
const hasMatchError = computed(() =>
  isSearching.value ? Boolean(searchError.value) : Boolean(matchError.value),
)
const hasBarLoadError = computed(() => Boolean(barLoadError.value))
const isBarReadonly = computed(() => needsLogin.value || hasBarLoadError.value)

/** Текст ошибки выбирает самый «ближний» сломанный источник. */
const barErrorText = computed(() => {
  if (hasBarLoadError.value) return barLoadError.value ?? 'Не удалось загрузить бар'
  if (hasCatalogError.value) return 'Не удалось загрузить полки'
  return 'Не удалось подобрать коктейли'
})
const showSkeletons = computed(
  () =>
    isBarInitialLoading.value || (isSearching.value ? isSearchPending.value : isMatchLoading.value),
)

const hasEmptyBar = computed(
  () =>
    !isBarInitialLoading.value &&
    !needsLogin.value &&
    !hasBarLoadError.value &&
    ingredientIds.value.length === 0,
)

const headerSummary = computed(() => {
  if (needsLogin.value || hasBarLoadError.value || isBarInitialLoading.value) return ''
  const count = ingredientIds.value.length
  if (count === 0) return ''
  return `${count} ${pluralRu(count, INGREDIENT_FORMS)} на полке`
})

const sectionHeading = computed(() =>
  isSearching.value ? 'Результаты поиска' : 'Что можно смешать',
)

const resultsSummary = computed(() => {
  if (hasBarLoadError.value || needsLogin.value) return ''

  // В режиме поиска счётчик другой: фильтры не применены, «докупки» в нём нет.
  if (isSearching.value) {
    if (isSearchPending.value) return ''
    const found = visibleCocktails.value.length
    return `найдено ${found} ${pluralRu(found, COCKTAIL_FORMS)}`
  }

  if (showSkeletons.value || hasEmptyBar.value) return ''

  // `total` считаем с тем же фильтром по имени, что и `shown`: иначе поиск
  // занижает выдачу, а «ещё N с докупкой» раздувается остатком справочника.
  const total = filterMatches(
    cocktails.value,
    MATCH_MAX_MISSING,
    query.value,
    strictExtras.value,
  ).length
  const shown = visibleCocktails.value.length
  const readyCount = visibleCocktails.value.filter((item) => item.missingCore.length === 0).length
  const hidden = total - shown

  if (maxMissing.value === 0) {
    if (shown === total) return `${total} ${pluralRu(total, COCKTAIL_FORMS)} сейчас`
    return `${shown} ${pluralRu(shown, COCKTAIL_FORMS)} сейчас · ещё ${hidden} с докупкой`
  }

  const shownPart = `${shown} ${pluralRu(shown, COCKTAIL_FORMS)} (${readyCount} сейчас)`
  return hidden > 0 ? `${shownPart} · ещё ${hidden}` : shownPart
})

const nextMaxMissing = computed(() => Math.min(MATCH_MAX_MISSING, maxMissing.value + 1))

const emptySearchDescription = computed(() => {
  if (trimmedQuery.value !== '') return `По запросу «${trimmedQuery.value}» ничего не нашлось.`
  if (strictExtras.value) {
    return 'С текущим набором и строгими допами совпадений нет — ослабь фильтры или добавь ингредиенты.'
  }
  return 'С текущей полкой совпадений нет — разреши докупку или добавь ингредиенты.'
})

function addIngredientFromCard(id: string) {
  if (isBarReadonly.value || ingredientIds.value.includes(id)) return
  toggleIngredient(id)
}

function retry() {
  if (hasCatalogError.value) void refetchCatalog()
  if (hasMatchError.value) {
    if (isSearching.value) void refetchSearch()
    else void refetchMatch()
  }
  if (hasBarLoadError.value) reloadBar()
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <header class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div class="flex min-w-0 flex-col gap-1">
        <div class="flex flex-wrap items-baseline gap-2.5">
          <h1 class="text-foreground text-2xl font-semibold tracking-tight">Бар</h1>
          <span v-if="headerSummary" class="text-muted-foreground text-sm tabular-nums">
            {{ headerSummary }}
          </span>
        </div>
        <p class="text-muted-foreground text-sm">
          Отметь, что стоит на полке — покажу, что можно смешать.
        </p>
      </div>

      <div class="flex shrink-0 flex-col items-start gap-2 sm:items-end">
        <CocktailModeSwitch :model-value="mode" @update:model-value="switchMode" />

        <span
          v-if="isSaving"
          role="status"
          aria-live="polite"
          class="text-muted-foreground text-xs"
        >
          Сохраняем…
        </span>
        <div
          v-else-if="saveError"
          role="alert"
          class="flex items-center gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-xs text-red-400"
        >
          <span>{{ saveError }}</span>
          <button
            type="button"
            class="focus-visible:ring-ring cursor-pointer rounded-sm font-medium text-red-300 underline underline-offset-2 transition-colors hover:text-red-200 focus-visible:ring-2 focus-visible:outline-none"
            @click="retrySave"
          >
            Повторить
          </button>
        </div>
      </div>
    </header>

    <CocktailBarField
      v-if="!needsLogin"
      :chips="barChips"
      :is-loading="isBarInitialLoading || isCatalogLoading"
      :readonly="isBarReadonly"
      :has-load-error="hasBarLoadError"
      :guest-import-count="canImportGuestBar ? guestIngredientIds.length : 0"
      @remove="toggleIngredient"
      @add="isAddDialogOpen = true"
      @import-guest="importGuestBar"
    />

    <CocktailAddDialog
      v-model:open="isAddDialogOpen"
      :shelves="shelves"
      :selected-ids="ingredientIds"
      :is-loading="isCatalogLoading"
      :has-error="hasCatalogError"
      @toggle="toggleIngredient"
      @clear="setAll([])"
      @retry="refetchCatalog()"
    />

    <section class="flex min-w-0 flex-col gap-4">
      <ErrorRetry
        v-if="hasCatalogError || hasMatchError || hasBarLoadError"
        :message="barErrorText"
        @retry="retry"
      />

      <div
        v-if="!needsLogin"
        class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
      >
        <div class="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <h2 class="text-foreground text-[0.9375rem] font-semibold tracking-[-0.025em]">
            {{ sectionHeading }}
          </h2>
          <span v-if="resultsSummary" class="text-muted-foreground text-xs tabular-nums">
            {{ resultsSummary }}
          </span>
        </div>

        <div class="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          <div class="relative w-full sm:w-56">
            <Search
              aria-hidden="true"
              class="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            />
            <Input
              v-model="query"
              placeholder="Найти коктейль"
              aria-label="Найти коктейль"
              class="placeholder:text-muted-foreground/80 h-9 border-white/[0.1] bg-white/[0.03] pr-9 pl-9 focus-visible:border-white/25"
            />
            <button
              v-if="query.length > 0"
              type="button"
              aria-label="Очистить поиск"
              class="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute inset-y-0 end-0 flex cursor-pointer items-center justify-center rounded-r-md px-2.5 transition-colors focus-visible:ring-2 focus-visible:outline-none"
              @click="query = ''"
            >
              <X class="size-4" aria-hidden="true" />
            </button>
          </div>

          <CocktailFilters
            v-model="maxMissing"
            v-model:strict-extras="strictExtras"
            :disabled="isSearching"
          />
        </div>
      </div>

      <div v-if="showSkeletons" class="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Skeleton v-for="n in 4" :key="n" class="h-64 w-full rounded-xl" aria-hidden="true" />
      </div>

      <CocktailEmptyState
        v-else-if="needsLogin"
        title="Мой бар доступен после входа"
        description="Войди через Twitch, Kick, Telegram или GitHub — полка сохранится в аккаунте. Пока можно пользоваться гостевым режимом."
        :icon="Lock"
        accent
      >
        <Button size="sm" @click="loginDialog.open()">Войти</Button>
        <Button
          variant="outline"
          size="sm"
          class="border-white/15 bg-white/[0.03] hover:bg-white/[0.08]"
          @click="switchMode('guest')"
        >
          Открыть гостевой бар
        </Button>
      </CocktailEmptyState>

      <CocktailEmptyState
        v-else-if="hasEmptyBar && !isSearching"
        title="Бар пока пуст"
        description="Отметь, что стоит на полке — сразу покажу, что можно смешать."
        :icon="Martini"
        accent
      >
        <Button size="sm" @click="isAddDialogOpen = true">Выбрать ингредиенты</Button>
      </CocktailEmptyState>

      <CocktailEmptyState
        v-else-if="visibleCocktails.length === 0 && !hasMatchError && !hasBarLoadError"
        title="Ничего не нашлось"
        :description="emptySearchDescription"
        :icon="isSearching ? SearchX : Martini"
      >
        <Button
          v-if="isSearching"
          variant="outline"
          size="sm"
          class="gap-1.5 border-white/15 bg-white/[0.03] hover:bg-white/[0.08]"
          @click="query = ''"
        >
          <RotateCcw class="size-3.5" aria-hidden="true" />
          <span>Сбросить поиск</span>
        </Button>
        <template v-else>
          <Button
            v-if="maxMissing < MATCH_MAX_MISSING"
            variant="outline"
            size="sm"
            class="border-white/15 bg-white/[0.03] hover:bg-white/[0.08]"
            @click="maxMissing = nextMaxMissing"
          >
            Показать с докупкой (+{{ nextMaxMissing }})
          </Button>
          <Button
            v-if="strictExtras"
            variant="outline"
            size="sm"
            class="border-white/15 bg-white/[0.03] hover:bg-white/[0.08]"
            @click="strictExtras = false"
          >
            Отключить строгие допы
          </Button>
        </template>
      </CocktailEmptyState>

      <div v-else class="grid grid-cols-1 gap-4 md:grid-cols-2">
        <CocktailCard
          v-for="cocktail in visibleCocktails"
          :key="cocktail.id"
          :cocktail="cocktail"
          :readonly="isBarReadonly"
          @add-ingredient="addIngredientFromCard"
        />
      </div>
    </section>
  </div>
</template>

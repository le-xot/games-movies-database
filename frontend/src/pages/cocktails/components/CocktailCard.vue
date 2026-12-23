<script setup lang="ts">
import { computed } from 'vue'
import { CocktailTier } from '@/lib/api'
import { toSafeHttpUrl } from '@/utils/generate-watch-link'
import { pluralRu } from '@/utils/plural-ru'
import type { CocktailMethodValue, MatchedCocktail } from '@/pages/cocktails/types'

const METHOD_LABELS: Record<CocktailMethodValue, string> = {
  SHAKE: 'шейкер',
  STIR: 'размешать',
  BUILD: 'билд',
  BLEND: 'блендер',
}

const INGREDIENT_FORMS = ['ингредиента', 'ингредиентов', 'ингредиентов'] as const

const props = defineProps<{
  cocktail: MatchedCocktail
}>()

const methodLabel = computed(() => METHOD_LABELS[props.cocktail.method])
const missingCoreLabel = computed(() => props.cocktail.missingCore.join(', '))
const missingExtraLabel = computed(() => props.cocktail.missingExtra.join(', '))
/** Число недостающих обязательных строк: столько нужно докупить до сборки. */
const missingCount = computed(() => props.cocktail.missingCore.length)

/**
 * Считаем только обязательные строки: необязательные (`EXTRA`/`FREE`) и так
 * подписаны отдельным «По желанию», и в счётчике они читались бы как нехватка.
 */
const coreCountLabel = computed(() => {
  const core = props.cocktail.ingredients.filter(
    (ingredient) => ingredient.tier === CocktailTier.CORE,
  )
  if (core.length === 0) return null

  const present = core.filter((ingredient) => ingredient.present).length
  return `${present} из ${core.length} ${pluralRu(core.length, INGREDIENT_FORMS)}`
})

/** Вторая строка шапки: посуда и счётчик обязательных строк, если он есть. */
const summaryLine = computed(() =>
  [props.cocktail.glass, coreCountLabel.value].filter(Boolean).join(' · '),
)
</script>

<template>
  <article
    class="flex flex-col gap-4 rounded-xl border border-white/10 p-4 transition-colors hover:border-white/20"
  >
    <header class="flex flex-col gap-1">
      <div class="flex items-start justify-between gap-3">
        <h3 class="text-lg leading-tight font-semibold">{{ cocktail.name }}</h3>
        <div class="flex shrink-0 items-center gap-2">
          <span
            v-if="missingCount > 0"
            class="rounded-full bg-amber-400/10 px-2 py-0.5 text-[0.6875rem] font-medium text-amber-400"
            :aria-label="`Не хватает ${missingCount} ${pluralRu(missingCount, INGREDIENT_FORMS)}`"
          >
            не хватает {{ missingCount }}
          </span>
          <span class="text-muted-foreground text-xs tracking-wide uppercase">
            {{ methodLabel }}
          </span>
        </div>
      </div>
      <p class="text-muted-foreground text-xs">{{ summaryLine }}</p>
    </header>

    <ul class="flex flex-col gap-1">
      <li
        v-for="ingredient in cocktail.ingredients"
        :key="ingredient.id"
        class="flex items-baseline gap-2 text-sm"
      >
        <span
          class="size-1.5 shrink-0 self-center rounded-full"
          :class="ingredient.present ? 'bg-green-500' : 'bg-zinc-600'"
          aria-hidden="true"
        />
        <span :class="ingredient.present ? 'text-foreground' : 'text-muted-foreground'">
          {{ ingredient.name }}
        </span>
        <span class="text-muted-foreground ml-auto shrink-0 text-xs tabular-nums">
          {{ ingredient.amount }}
        </span>
      </li>
    </ul>

    <div v-if="missingCoreLabel" class="text-xs text-amber-400">
      Не хватает: {{ missingCoreLabel }}
    </div>
    <div v-if="missingExtraLabel" class="text-muted-foreground text-xs">
      По желанию: {{ missingExtraLabel }}
    </div>
    <p v-if="cocktail.garnish" class="text-muted-foreground text-xs">
      Украшение: {{ cocktail.garnish }}
    </p>
    <p v-if="cocktail.note" class="text-muted-foreground text-xs italic">{{ cocktail.note }}</p>

    <footer class="text-muted-foreground mt-auto border-t border-white/10 pt-2 text-xs">
      Источник:
      <a
        v-if="toSafeHttpUrl(cocktail.sourceUrl)"
        :href="toSafeHttpUrl(cocktail.sourceUrl) ?? undefined"
        target="_blank"
        rel="noreferrer noopener"
        class="hover:text-foreground underline underline-offset-2 transition-colors"
      >
        {{ cocktail.sourceName }}
      </a>
      <span v-else>{{ cocktail.sourceName }}</span>
    </footer>
  </article>
</template>

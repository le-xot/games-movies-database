<script setup lang="ts">
import { Check, Circle, Plus } from '@lucide/vue'
import { computed } from 'vue'
import { CocktailTier } from '@/lib/api'
import { toSafeHttpUrl } from '@/utils/generate-watch-link'
import { pluralRu } from '@/utils/plural-ru'
import type { CocktailMethodValue, MatchedCocktail } from '@/pages/cocktails/types'

const METHOD_LABELS: Record<CocktailMethodValue, string> = {
  SHAKE: 'шейкер',
  STIR: 'размешать',
  BUILD: 'в бокале',
  BLEND: 'блендер',
}

const INGREDIENT_FORMS = ['ингредиента', 'ингредиентов', 'ингредиентов'] as const

const props = defineProps<{
  cocktail: MatchedCocktail
  readonly?: boolean
}>()

const emit = defineEmits<{
  addIngredient: [id: string]
}>()

const methodLabel = computed(() => METHOD_LABELS[props.cocktail.method])
const missingCoreLabel = computed(() => props.cocktail.missingCore.join(', '))
const missingCount = computed(() => props.cocktail.missingCore.length)

/**
 * Считаем только обязательные строки: необязательные (`EXTRA`/`FREE`) не
 * считаются нехваткой и подписаны прямо в списке.
 */
const coreCountLabel = computed(() => {
  const core = props.cocktail.ingredients.filter(
    (ingredient) => ingredient.tier === CocktailTier.CORE,
  )
  if (core.length === 0) return null

  const present = core.filter((ingredient) => ingredient.present).length
  return `${present} из ${core.length} ${pluralRu(core.length, INGREDIENT_FORMS)}`
})

const summaryLine = computed(() =>
  [props.cocktail.glass, methodLabel.value, coreCountLabel.value].filter(Boolean).join(' · '),
)
</script>

<template>
  <article
    class="flex flex-col gap-3.5 rounded-xl border border-white/[0.08] bg-white/[0.025] p-4 shadow-none transition-colors duration-150 hover:border-white/[0.16] hover:bg-white/[0.04]"
  >
    <header class="flex flex-col gap-1">
      <div class="flex items-start justify-between gap-3">
        <h3 class="text-foreground text-[0.9375rem] leading-snug font-semibold tracking-[-0.01em]">
          {{ cocktail.name }}
        </h3>
        <span
          v-if="missingCount === 0"
          class="inline-flex shrink-0 items-center rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[0.6875rem] font-medium text-amber-200 ring-1 ring-amber-500/30 ring-inset"
        >
          можно смешать
        </span>
        <span
          v-else
          class="text-muted-foreground inline-flex shrink-0 items-center rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[0.6875rem] font-medium tabular-nums"
          :aria-label="`Не хватает ${missingCount} ${pluralRu(missingCount, INGREDIENT_FORMS)}`"
        >
          не хватает {{ missingCount }}
        </span>
      </div>
      <p class="text-muted-foreground text-xs tabular-nums">{{ summaryLine }}</p>
    </header>

    <ul class="flex flex-col gap-1">
      <li
        v-for="ingredient in cocktail.ingredients"
        :key="ingredient.id"
        class="flex min-h-7 items-center gap-2 text-sm"
      >
        <span class="flex w-6 shrink-0 items-center justify-center">
          <template v-if="ingredient.tier === CocktailTier.FREE">
            <span class="size-1.5 rounded-full bg-white/35" aria-hidden="true" />
            <span class="sr-only">базовый ингредиент</span>
          </template>

          <template v-else-if="ingredient.present">
            <Check class="text-foreground size-3.5" aria-hidden="true" />
            <span class="sr-only">есть в баре</span>
          </template>

          <template v-else-if="ingredient.tier === CocktailTier.EXTRA">
            <span
              class="size-3 rounded-full border border-dashed border-white/30"
              aria-hidden="true"
            />
            <span class="sr-only">по желанию</span>
          </template>

          <button
            v-else-if="!readonly"
            type="button"
            class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex size-6 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/[0.04] transition-colors hover:border-amber-500/40 hover:bg-amber-500/15 focus-visible:ring-2 focus-visible:outline-none"
            :aria-label="`Добавить «${ingredient.name}» в бар`"
            :title="`Добавить «${ingredient.name}» в бар`"
            @click="emit('addIngredient', ingredient.id)"
          >
            <Plus class="size-3.5" aria-hidden="true" />
          </button>

          <template v-else>
            <Circle class="text-muted-foreground/50 size-3.5" aria-hidden="true" />
            <span class="sr-only">нет в баре</span>
          </template>
        </span>

        <span
          class="flex min-w-0 flex-wrap items-baseline gap-x-1.5"
          :class="
            ingredient.tier === CocktailTier.FREE
              ? 'text-foreground/85'
              : ingredient.present
                ? 'text-foreground'
                : 'text-muted-foreground'
          "
        >
          <span>{{ ingredient.name }}</span>
          <span
            v-if="ingredient.tier === CocktailTier.FREE"
            class="text-muted-foreground text-[0.6875rem]"
          >
            база
          </span>
          <span
            v-else-if="!ingredient.present && ingredient.tier === CocktailTier.EXTRA"
            class="text-muted-foreground text-[0.6875rem]"
          >
            доп.
          </span>
        </span>

        <span class="text-muted-foreground ml-auto shrink-0 text-xs tabular-nums">
          {{ ingredient.amount }}
        </span>
      </li>
    </ul>

    <div
      v-if="missingCoreLabel || cocktail.garnish || cocktail.note"
      class="flex flex-col gap-1 text-xs"
    >
      <p v-if="missingCoreLabel" class="text-muted-foreground">
        Докупить: <span class="text-foreground/90">{{ missingCoreLabel }}</span>
      </p>
      <p v-if="cocktail.garnish" class="text-muted-foreground">Украшение: {{ cocktail.garnish }}</p>
      <p v-if="cocktail.note" class="text-muted-foreground">{{ cocktail.note }}</p>
    </div>

    <footer class="text-muted-foreground mt-auto border-t border-white/[0.07] pt-2.5 text-xs">
      Источник:
      <a
        v-if="toSafeHttpUrl(cocktail.sourceUrl)"
        :href="toSafeHttpUrl(cocktail.sourceUrl) ?? undefined"
        target="_blank"
        rel="noreferrer noopener"
        class="hover:text-foreground focus-visible:ring-ring rounded-sm underline underline-offset-2 transition-colors focus-visible:ring-2 focus-visible:outline-none"
      >
        {{ cocktail.sourceName }}
      </a>
      <span v-else>{{ cocktail.sourceName }}</span>
    </footer>
  </article>
</template>

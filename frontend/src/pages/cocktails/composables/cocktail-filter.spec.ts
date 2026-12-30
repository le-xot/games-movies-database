import { describe, expect, it } from 'bun:test'
import { CocktailTier } from '@/lib/api'
import {
  filterMatches,
  rankMatchedCocktails,
  searchMatches,
} from '@/pages/cocktails/composables/cocktail-filter'
import type { MatchedCocktail } from '@/pages/cocktails/types'

function cocktail(
  name: string,
  missingCore: string[] = [],
  missingExtra: string[] = [],
  ingredients: MatchedCocktail['ingredients'] = [],
): MatchedCocktail {
  return {
    id: name.toLowerCase(),
    name,
    method: 'SHAKE',
    glass: 'Коктейльный',
    garnish: null,
    note: null,
    sourceName: 'Сборник',
    sourceUrl: null,
    ingredients,
    missingCore,
    missingExtra,
  }
}

function ingredient(
  id: string,
  tier: CocktailTier,
  present: boolean,
): MatchedCocktail['ingredients'][number] {
  return {
    id,
    name: id,
    amount: '50 мл',
    tier,
    present,
  }
}

describe('filterMatches', () => {
  const cocktails = [
    cocktail('Мохито'),
    cocktail('Негрони', ['Кампари']),
    cocktail('Дайкири', ['Лайм', 'Сироп']),
    cocktail('Маргарита', ['Текила', 'Лайм', 'Трипл сек']),
  ]

  it('keeps only complete cocktails when maxMissing is 0', () => {
    expect(filterMatches(cocktails, 0, '').map((item) => item.name)).toEqual(['Мохито'])
  })

  it('allows up to maxMissing missing core ingredients', () => {
    expect(filterMatches(cocktails, 2, '').map((item) => item.name)).toEqual([
      'Мохито',
      'Негрони',
      'Дайкири',
    ])
  })

  it('does not look at missing extra ingredients', () => {
    const withExtras = [cocktail('Сприц', [], ['Апельсин', 'Лёд'])]
    expect(filterMatches(withExtras, 0, '').map((item) => item.name)).toEqual(['Сприц'])
  })

  it('keeps a cocktail with a missing extra in the default mode', () => {
    const withExtras = [cocktail('Сприц', [], ['Биттер'])]
    expect(filterMatches(withExtras, 0, '', false).map((item) => item.name)).toEqual(['Сприц'])
  })

  it('hides a cocktail with a missing extra in the strict mode', () => {
    const withExtras = [cocktail('Сприц', [], ['Биттер']), cocktail('Мохито')]
    expect(filterMatches(withExtras, 3, '', true).map((item) => item.name)).toEqual(['Мохито'])
  })

  it('keeps a cocktail whose extras are all present in the strict mode', () => {
    const complete = [cocktail('Сприц', [], [])]
    expect(filterMatches(complete, 0, '', true).map((item) => item.name)).toEqual(['Сприц'])
  })

  it('matches the name case-insensitively', () => {
    expect(filterMatches(cocktails, 3, '  МАР ').map((item) => item.name)).toEqual(['Маргарита'])
  })

  it('returns everything for an empty query', () => {
    expect(filterMatches(cocktails, 3, '   ')).toHaveLength(cocktails.length)
  })

  it('preserves the original order', () => {
    expect(filterMatches(cocktails, 3, '').map((item) => item.name)).toEqual(
      cocktails.map((item) => item.name),
    )
  })

  it('does not mutate the input array', () => {
    const input = [...cocktails]
    filterMatches(input, 3, 'мо')
    expect(input).toHaveLength(cocktails.length)
  })
})

describe('searchMatches', () => {
  it('keeps a cocktail that needs more ingredients than the purchase filter allows', () => {
    const unmakeable = [cocktail('Негрони', ['Кампари', 'Красный вермут'])]

    expect(searchMatches(unmakeable, 'негрони').map((item) => item.name)).toEqual(['Негрони'])
  })

  it('matches the name case-insensitively and ignores surrounding spaces', () => {
    const cocktails = [cocktail('Негрони', ['Кампари']), cocktail('Мохито')]

    expect(searchMatches(cocktails, '  НЕГР ').map((item) => item.name)).toEqual(['Негрони'])
  })

  it('preserves the order of the matcher output', () => {
    const sorted = [
      cocktail('Апероль', []),
      cocktail('Бульвардье', ['Кампари']),
      cocktail('Негрони', ['Кампари']),
    ]

    expect(searchMatches(sorted, '').map((item) => item.name)).toEqual([
      'Апероль',
      'Бульвардье',
      'Негрони',
    ])
  })

  it('does not mutate the input array', () => {
    const input = [cocktail('Негрони', ['Кампари'])]
    searchMatches(input, 'нег')

    expect(input).toHaveLength(1)
  })
})

describe('rankMatchedCocktails', () => {
  it('ranks by missingCore ASC, then presentCore DESC, then Russian name ASC', () => {
    const input = [
      cocktail(
        'Ямайка',
        ['Сироп'],
        [],
        [ingredient('rom', CocktailTier.CORE, true), ingredient('ice', CocktailTier.EXTRA, true)],
      ),
      cocktail(
        'Беллини',
        ['Персик', 'Просекко'],
        [],
        [
          ingredient('a', CocktailTier.CORE, true),
          ingredient('b', CocktailTier.CORE, true),
          ingredient('c', CocktailTier.CORE, true),
        ],
      ),
      cocktail(
        'Негрони',
        ['Кампари'],
        [],
        [
          ingredient('gin', CocktailTier.CORE, true),
          ingredient('vermouth', CocktailTier.CORE, true),
        ],
      ),
      cocktail(
        'Авиация',
        ['Ликёр'],
        [],
        [ingredient('gin', CocktailTier.CORE, true), ingredient('lemon', CocktailTier.CORE, true)],
      ),
      cocktail('Мохито', [], [], [ingredient('rom', CocktailTier.CORE, true)]),
    ]

    expect(rankMatchedCocktails(input).map((item) => item.name)).toEqual([
      'Мохито',
      'Авиация',
      'Негрони',
      'Ямайка',
      'Беллини',
    ])
  })

  it('ignores EXTRA ingredients when counting present core matches', () => {
    const withManyExtras = cocktail(
      'Сприц',
      ['Апероль'],
      [],
      [
        ingredient('a', CocktailTier.CORE, true),
        ingredient('b', CocktailTier.EXTRA, true),
        ingredient('c', CocktailTier.EXTRA, true),
      ],
    )
    const withMoreCore = cocktail(
      'Яблочный сауэр',
      ['Лимон'],
      [],
      [ingredient('a', CocktailTier.CORE, true), ingredient('b', CocktailTier.CORE, true)],
    )

    expect(rankMatchedCocktails([withManyExtras, withMoreCore]).map((item) => item.name)).toEqual([
      'Яблочный сауэр',
      'Сприц',
    ])
  })

  it('does not mutate the input array', () => {
    const input = [cocktail('Негрони', ['Кампари']), cocktail('Мохито', [])]
    rankMatchedCocktails(input)
    expect(input.map((item) => item.name)).toEqual(['Негрони', 'Мохито'])
  })
})

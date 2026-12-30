import { CocktailTier } from '@/lib/api'
import type { MatchedCocktail } from '@/pages/cocktails/types'

/**
 * Фильтрация выдачи на клиенте.
 *
 * Матчинг запрашивается один раз с максимальным порогом (`maxMissing: 3`),
 * а сегменты докупки только сужают готовый список — это мгновенно и не ходит в сеть.
 *
 * `strictExtras` считает необязательные строки (`EXTRA`) обязательными: коктейль
 * с недостающим «по желанию» ингредиентом из выдачи пропадает.
 */
export function filterMatches(
  cocktails: MatchedCocktail[],
  maxMissing: number,
  query: string,
  strictExtras = false,
): MatchedCocktail[] {
  const needle = query.trim().toLowerCase()

  return cocktails.filter((cocktail) => {
    if (cocktail.missingCore.length > maxMissing) return false
    if (strictExtras && cocktail.missingExtra.length > 0) return false
    if (needle === '') return true
    return cocktail.name.toLowerCase().includes(needle)
  })
}

/**
 * Поиск по имени без порога недостающих.
 *
 * Режим поиска запрашивает справочник с `maxMissing: 50`, поэтому в выдачу
 * попадают и коктейли, которые сейчас не собрать. Порядок не трогаем: матчер
 * уже отсортировал по числу недостающих `CORE`, затем по имени.
 */
export function searchMatches(cocktails: MatchedCocktail[], query: string): MatchedCocktail[] {
  const needle = query.trim().toLowerCase()
  if (needle === '') return [...cocktails]

  return cocktails.filter((cocktail) => cocktail.name.toLowerCase().includes(needle))
}

function countPresentCore(cocktail: MatchedCocktail): number {
  let count = 0
  for (const ingredient of cocktail.ingredients) {
    if (ingredient.tier === CocktailTier.CORE && ingredient.present) count += 1
  }
  return count
}

/**
 * Ранжирование выдачи с докупкой (`+1..+3`): сначала меньше недостающих базовых,
 * затем больше уже совпадающих базовых ингредиентов, при равенстве — по имени.
 */
export function rankMatchedCocktails(cocktails: readonly MatchedCocktail[]): MatchedCocktail[] {
  return [...cocktails].sort((a, b) => {
    if (a.missingCore.length !== b.missingCore.length) {
      return a.missingCore.length - b.missingCore.length
    }
    const presentDiff = countPresentCore(b) - countPresentCore(a)
    if (presentDiff !== 0) return presentDiff
    return a.name.localeCompare(b.name, 'ru')
  })
}

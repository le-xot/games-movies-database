import process from 'node:process'
import { RecordGenre } from '@gmdb/contract'
import { drizzle } from 'drizzle-orm/bun-sql'
import { createSqlClient } from '../lib/connection'
import { cocktailIngredients, cocktailRecipeItems, cocktails, suggestionRules } from '../schema'
import { CATALOG } from './catalog'
import { validateCatalog } from './validate'
import { seedWordle } from './wordle/seed-wordle'
import type { SQL } from 'bun'

async function seedCocktails(sql: SQL): Promise<boolean> {
  const [counts] = await sql<{ ingredients: number; cocktails: number }[]>`
    select
      (select count(*)::int from cocktail_ingredients) as ingredients,
      (select count(*)::int from cocktails) as cocktails
  `

  // Проверяем обе таблицы: непустые коктейли при пустых ингредиентах — это
  // тоже «каталог уже есть», и вставка упала бы на unique violation.
  if ((counts?.ingredients ?? 0) > 0 || (counts?.cocktails ?? 0) > 0) {
    console.log('Catalog already populated, skipping seed')
    return true
  }

  const problems = validateCatalog(CATALOG)

  if (problems.length > 0) {
    console.error('❌ Catalog validation failed:')
    for (const problem of problems) {
      console.error(`  - ${problem}`)
    }
    return false
  }

  const db = drizzle(sql)

  await db.transaction(async (tx) => {
    await tx.insert(cocktailIngredients).values(
      CATALOG.ingredients.map((ingredient, index) => ({
        id: ingredient.id,
        name: ingredient.name,
        category: ingredient.category,
        defaultTier: ingredient.defaultTier,
        sortOrder: ingredient.sortOrder ?? index,
      })),
    )

    await tx.insert(cocktails).values(
      CATALOG.cocktails.map((cocktail, index) => ({
        id: cocktail.id,
        name: cocktail.name,
        method: cocktail.method,
        glass: cocktail.glass,
        garnish: cocktail.garnish,
        note: cocktail.note,
        iba: cocktail.iba ?? false,
        sortOrder: cocktail.sortOrder ?? index,
        sourceName: cocktail.sourceName,
        sourceUrl: cocktail.sourceUrl ?? null,
      })),
    )

    const items = CATALOG.cocktails.flatMap((cocktail) =>
      cocktail.items.map((item, position) => ({
        cocktailId: cocktail.id,
        ingredientId: item.ingredientId,
        amount: item.amount,
        tier: item.tier ?? null,
        position,
      })),
    )

    if (items.length > 0) {
      await tx.insert(cocktailRecipeItems).values(items)
    }
  })

  console.log(
    `✅ Catalog seeded: ${CATALOG.ingredients.length} ingredients, ${CATALOG.cocktails.length} cocktails`,
  )
  return true
}

async function seedSuggestionRules(sql: SQL): Promise<boolean> {
  const db = drizzle(sql)
  await db
    .insert(suggestionRules)
    .values(Object.values(RecordGenre).map((genre) => ({ genre, permission: true })))
    .onConflictDoNothing({ target: suggestionRules.genre })
  console.log('✅ Suggestion rules seeded (existing values preserved)')
  return true
}

/**
 * Одноразовый бутстрап справочников (каталог коктейлей, словарь Вордли, правила советов).
 *
 * Источник правды — прод-база: каждый бутстрап наполняет только пустые
 * таблицы или недостающие строки, а существующие значения сохраняет.
 */
export async function runSeed(sql: SQL): Promise<boolean> {
  const cocktailsOk = await seedCocktails(sql)
  const wordleOk = await seedWordle(sql)
  const rulesOk = await seedSuggestionRules(sql)
  return cocktailsOk && wordleOk && rulesOk
}

async function main() {
  const sql = createSqlClient()

  if (!sql) return

  try {
    const ok = await runSeed(sql)
    if (!ok) {
      process.exitCode = 1
    }
  } catch (error) {
    console.error('❌ Reference seed failed:', error)
    process.exitCode = 1
  } finally {
    await sql.close()
  }
}

if (import.meta.main) {
  await main()
}

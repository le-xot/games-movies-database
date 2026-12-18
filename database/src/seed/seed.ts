import process from 'node:process'
import { drizzle } from 'drizzle-orm/bun-sql'
import { createSqlClient } from '../lib/connection'
import { cocktailIngredients, cocktailRecipeItems, cocktails } from '../schema'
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
    console.log('Каталог уже наполнен, бутстрап пропущен')
    return true
  }

  const problems = validateCatalog(CATALOG)

  if (problems.length > 0) {
    console.error('❌ Каталог не прошёл валидацию:')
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
    `✅ Каталог наполнен: ${CATALOG.ingredients.length} ингредиентов, ${CATALOG.cocktails.length} коктейлей`,
  )
  return true
}

/**
 * Одноразовый бутстрап справочников (каталог коктейлей и словарь Вордли).
 *
 * Источник правды — прод-база: каждый бутстрап наполняет только пустые
 * таблицы, а на непустых молча выходит с кодом 0.
 */
export async function runSeed(sql: SQL): Promise<boolean> {
  const cocktailsOk = await seedCocktails(sql)
  const wordleOk = await seedWordle(sql)
  return cocktailsOk && wordleOk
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
    console.error('❌ Бутстрап справочников не удался:', error)
    process.exitCode = 1
  } finally {
    await sql.close()
  }
}

if (import.meta.main) {
  await main()
}

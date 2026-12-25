import { expect, it } from 'bun:test'
import { RecordGenre } from '@gmdb/contract'
import {
  cocktailBarItems,
  cocktailIngredients,
  cocktailRecipeItems,
  cocktails,
  limits,
  suggestionRules,
  users,
} from '@gmdb/database/schema'
import { CATALOG, runSeed } from '@gmdb/database/seed'
import { and, eq } from 'drizzle-orm'
import { seedUser } from './helpers/fixtures'
import { setupIntegrationSuite } from './helpers/suite'

setupIntegrationSuite('Cocktails schema (integration)', ({ sql, db }) => {
  async function seedIngredient(id: string) {
    await db.insert(cocktailIngredients).values({
      id,
      name: id,
      category: 'SPIRIT',
      defaultTier: 'CORE',
      sortOrder: 0,
    })
  }

  it('rejects deleting an ingredient referenced by a recipe', async () => {
    await seedIngredient('gin')
    await db.insert(cocktails).values({
      id: 'martini',
      name: 'Мартини',
      method: 'STIR',
      glass: 'Коктейльный',
      sourceName: 'IBA',
    })
    await db
      .insert(cocktailRecipeItems)
      .values({ cocktailId: 'martini', ingredientId: 'gin', amount: '60 мл', position: 0 })

    // Drizzle query builder — лишь thenable, `expect().rejects` требует настоящий Promise.
    const deleteGin = async () =>
      db.delete(cocktailIngredients).where(eq(cocktailIngredients.id, 'gin'))

    await expect(deleteGin()).rejects.toThrow()
  })

  it('drops bar items when the ingredient or the user is deleted', async () => {
    const user = await seedUser(db, 'bar-owner')
    await seedIngredient('lime')
    await db.insert(cocktailBarItems).values({ userId: user.id, ingredientId: 'lime' })

    expect(await db.select().from(cocktailBarItems)).toHaveLength(1)

    await db.delete(cocktailIngredients).where(eq(cocktailIngredients.id, 'lime'))
    expect(await db.select().from(cocktailBarItems)).toHaveLength(0)

    await seedIngredient('lime')
    await db.insert(cocktailBarItems).values({ userId: user.id, ingredientId: 'lime' })
    expect(await db.select().from(cocktailBarItems)).toHaveLength(1)

    await db.delete(users).where(eq(users.id, user.id))
    expect(await db.select().from(cocktailBarItems)).toHaveLength(0)
  })

  it('runSeed is idempotent, preserves existing settings, and backfills missing recipe items without position collisions', async () => {
    await db.insert(limits).values({ name: 'SUGGESTION', quantity: 99 })
    await db.insert(suggestionRules).values({ genre: RecordGenre.ANIME, permission: false })

    const sampleCocktail = CATALOG.cocktails[0]!
    const firstItem = sampleCocktail.items[0]!
    const secondItem = sampleCocktail.items[1]!
    const secondIngredient = CATALOG.ingredients.find((ing) => ing.id === secondItem.ingredientId)!

    await db.insert(cocktailIngredients).values({
      id: secondIngredient.id,
      name: secondIngredient.name,
      category: secondIngredient.category,
      defaultTier: secondIngredient.defaultTier,
      sortOrder: secondIngredient.sortOrder ?? 0,
    })
    await db.insert(cocktails).values({
      id: sampleCocktail.id,
      name: sampleCocktail.name,
      method: sampleCocktail.method,
      glass: sampleCocktail.glass,
      garnish: sampleCocktail.garnish,
      note: sampleCocktail.note,
      iba: sampleCocktail.iba ?? false,
      sortOrder: sampleCocktail.sortOrder ?? 0,
      sourceName: sampleCocktail.sourceName,
      sourceUrl: sampleCocktail.sourceUrl ?? null,
    })
    // Deliberately occupy position 0 with items[1] to simulate a non-tail catalog insert.
    await db.insert(cocktailRecipeItems).values({
      cocktailId: sampleCocktail.id,
      ingredientId: secondItem.ingredientId,
      amount: secondItem.amount,
      tier: secondItem.tier ?? null,
      position: 0,
    })

    const expectedRecipeItems = CATALOG.cocktails.reduce(
      (sum, cocktail) => sum + cocktail.items.length,
      0,
    )

    expect(await runSeed(sql)).toBe(true)

    const [limitRow] = await db.select().from(limits).where(eq(limits.name, 'SUGGESTION'))
    expect(limitRow?.quantity).toBe(99)

    const rules = await db.select().from(suggestionRules)
    expect(rules).toHaveLength(Object.values(RecordGenre).length)
    expect(rules.find((r) => r.genre === RecordGenre.ANIME)?.permission).toBe(false)

    expect(await db.select().from(cocktailIngredients)).toHaveLength(CATALOG.ingredients.length)
    expect(await db.select().from(cocktails)).toHaveLength(CATALOG.cocktails.length)
    expect(await db.select().from(cocktailRecipeItems)).toHaveLength(expectedRecipeItems)

    const [preservedSecond] = await db
      .select()
      .from(cocktailRecipeItems)
      .where(
        and(
          eq(cocktailRecipeItems.cocktailId, sampleCocktail.id),
          eq(cocktailRecipeItems.ingredientId, secondItem.ingredientId),
        ),
      )
    const [backfilledFirst] = await db
      .select()
      .from(cocktailRecipeItems)
      .where(
        and(
          eq(cocktailRecipeItems.cocktailId, sampleCocktail.id),
          eq(cocktailRecipeItems.ingredientId, firstItem.ingredientId),
        ),
      )
    expect(preservedSecond?.position).toBe(0)
    expect(backfilledFirst?.position).toBeGreaterThan(0)

    // Second run stays completely idempotent.
    expect(await runSeed(sql)).toBe(true)
    expect(await db.select().from(cocktailRecipeItems)).toHaveLength(expectedRecipeItems)
  })
})

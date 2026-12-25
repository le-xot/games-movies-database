import {
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import { cocktailIngredients } from './cocktail-ingredients'
import { cocktails } from './cocktails'
import { cocktailTierEnum } from './enums'

export const cocktailRecipeItems = pgTable(
  'cocktail_recipe_items',
  {
    cocktailId: text('cocktailId').notNull(),
    ingredientId: text('ingredientId').notNull(),
    amount: text('amount').notNull(),
    tier: cocktailTierEnum('tier'),
    position: integer('position').notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.cocktailId, table.ingredientId],
      name: 'cocktail_recipe_items_cocktailId_ingredientId_pkey',
    }),
    index('cocktail_recipe_items_ingredientId_idx').on(table.ingredientId),
    uniqueIndex('cocktail_recipe_items_cocktailId_position_key').on(
      table.cocktailId,
      table.position,
    ),
    foreignKey({
      columns: [table.cocktailId],
      foreignColumns: [cocktails.id],
      name: 'cocktail_recipe_items_cocktailId_fkey',
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
    foreignKey({
      columns: [table.ingredientId],
      foreignColumns: [cocktailIngredients.id],
      name: 'cocktail_recipe_items_ingredientId_fkey',
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
  ],
)

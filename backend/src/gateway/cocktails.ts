import { CocktailMethod, CocktailTier, IngredientCategory } from '@gmdb/contract'
import { Elysia, t } from 'elysia'
import { type Authenticator, requireAuthenticated } from '@backend/gateway/auth'
import { publicErrors, standardErrors } from '@backend/gateway/errors'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

const ingredientCategorySchema = t.Enum(IngredientCategory)
const cocktailTierSchema = t.Enum(CocktailTier)
const cocktailMethodSchema = t.Enum(CocktailMethod)

const CocktailIngredientDTO = t.Object({
  id: t.String(),
  name: t.String(),
  amount: t.String(),
  tier: cocktailTierSchema,
  present: t.Boolean(),
})

const CocktailDTO = t.Object({
  id: t.String(),
  name: t.String(),
  method: cocktailMethodSchema,
  glass: t.String(),
  garnish: t.Nullable(t.String()),
  note: t.Nullable(t.String()),
  sourceName: t.String(),
  sourceUrl: t.Nullable(t.String()),
  ingredients: t.Array(CocktailIngredientDTO),
  missingCore: t.Array(t.String()),
  missingExtra: t.Array(t.String()),
})

const CocktailShelfIngredientDTO = t.Object({
  id: t.String(),
  name: t.String(),
})

const CocktailShelfDTO = t.Object({
  id: ingredientCategorySchema,
  title: t.String(),
  ingredients: t.Array(CocktailShelfIngredientDTO),
})

const CocktailCatalogDTO = t.Object({
  shelves: t.Array(CocktailShelfDTO),
})

const MatchCocktailsDTO = t.Object({
  ingredientIds: t.Array(t.String(), { maxItems: 300 }),
  maxMissing: t.Integer({ minimum: 0, maximum: 50 }),
})

const CocktailBarDTO = t.Object({
  ingredientIds: t.Array(t.String(), { maxItems: 300 }),
})

export const cocktailModels = {
  IngredientCategory: ingredientCategorySchema,
  CocktailTier: cocktailTierSchema,
  CocktailMethod: cocktailMethodSchema,
  CocktailIngredientDTO,
  CocktailDTO,
  CocktailShelfIngredientDTO,
  CocktailShelfDTO,
  CocktailCatalogDTO,
  MatchCocktailsDTO,
  CocktailBarDTO,
}

export type MatchCocktailsInput = typeof MatchCocktailsDTO.static
export type CocktailCatalog = typeof CocktailCatalogDTO.static
export type MatchedCocktail = typeof CocktailDTO.static

export interface CocktailsPort {
  getCatalog(): Promise<CocktailCatalog>
  match(input: MatchCocktailsInput): Promise<MatchedCocktail[]>
  getBar(userId: string): Promise<{ ingredientIds: string[] }>
  setBar(userId: string, ingredientIds: string[]): Promise<{ ingredientIds: string[] }>
}

export interface CocktailRouteDeps {
  cocktails: CocktailsPort
  auth: Authenticator
  rateLimit: RateLimiter
}

export function cocktailRoutes({ cocktails, auth, rateLimit }: CocktailRouteDeps) {
  const limit = rateLimitGuard(rateLimit)

  const requireBarOwner = async (request: Request) => await requireAuthenticated(auth, request)

  return new Elysia({ name: 'cocktails' })
    .get(
      '/cocktails/catalog',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)

        return await cocktails.getCatalog()
      },
      {
        response: { 200: CocktailCatalogDTO, ...publicErrors() },
      },
    )
    .post(
      '/cocktails/match',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)

        return await cocktails.match(ctx.body)
      },
      {
        body: MatchCocktailsDTO,
        response: {
          200: t.Array(CocktailDTO),
          ...publicErrors(),
        },
      },
    )
    .get(
      '/cocktails/bar',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)

        return await cocktails.getBar((await requireBarOwner(ctx.request)).id)
      },
      {
        response: { 200: CocktailBarDTO, ...standardErrors() },
      },
    )
    .put(
      '/cocktails/bar',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.cocktailBar)

        return await cocktails.setBar(
          (await requireBarOwner(ctx.request)).id,
          ctx.body.ingredientIds,
        )
      },
      {
        body: CocktailBarDTO,
        response: { 200: CocktailBarDTO, ...standardErrors() },
      },
    )
}

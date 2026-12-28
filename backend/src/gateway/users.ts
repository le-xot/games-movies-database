import { Elysia, t } from 'elysia'
import {
  ADMIN_ROLES,
  requireAuthenticated,
  UserEntity,
  type Authenticator,
  type GatewayUser,
} from '@backend/gateway/auth'
import { serializeTokenCookie } from '@backend/gateway/cookies'
import { publicErrors, standardErrors } from '@backend/gateway/errors'
import { AccountPlatform as accountPlatformSchema } from '@backend/gateway/models'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { NotFoundError } from '@backend/utils/errors'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

export const UserAccountEntity = t.Object({
  id: t.Number(),
  userId: t.String(),
  platform: accountPlatformSchema,
  platformUserId: t.String(),
  platformLogin: t.String(),
  platformAvatar: t.Nullable(t.String()),
  createdAt: t.String(),
})

const UserWithAccountsEntitySchema = t.Object({
  ...UserEntity.properties,
  accounts: t.Array(UserAccountEntity),
})

const OwnerProfileEntitySchema = t.Object({
  login: t.String(),
  profileImageUrl: t.String(),
  avatarFrameId: t.Nullable(t.String()),
})

const OwnerProfileResponseSchema = t.Object({
  owner: t.Nullable(OwnerProfileEntitySchema),
})

const MergeUsersDto = t.Object({
  sourceUserId: t.String({ minLength: 1 }),
})

export const MergeUsersResultEntity = t.Object({
  accountsMoved: t.Number(),
  accountsDropped: t.Number(),
  likesMoved: t.Number(),
  likesDropped: t.Number(),
  ratingsMoved: t.Number(),
  ratingsDropped: t.Number(),
  suggestionsMoved: t.Number(),
  wordleGamesMoved: t.Number(),
  wordleGamesDropped: t.Number(),
})

export type UserAccount = typeof UserAccountEntity.static
export type GatewayUserWithAccounts = typeof UserWithAccountsEntitySchema.static
export type MergeResult = typeof MergeUsersResultEntity.static
export type OwnerProfile = typeof OwnerProfileEntitySchema.static

export interface UsersService {
  getAll(): Promise<GatewayUserWithAccounts[]>
  getOwner(): Promise<OwnerProfile | null>
  getById(id: string): Promise<GatewayUser | null>
  getAccounts(id: string): Promise<UserAccount[]>
  remove(id: string): Promise<void>
  merge(targetId: string, sourceUserId: string): Promise<MergeResult>
  issueToken?(userId: string): Promise<string | null>
}

export interface UserRouteDeps {
  users: UsersService
  auth: Authenticator
  rateLimit: RateLimiter
  production?: boolean
}

export function userRoutes({ users, auth, rateLimit, production = false }: UserRouteDeps) {
  const limit = rateLimitGuard(rateLimit)

  return new Elysia({ name: 'users' })
    .get(
      '/users',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)
        await requireAuthenticated(auth, ctx.request, ADMIN_ROLES)

        return await users.getAll()
      },
      {
        response: {
          200: t.Array(UserWithAccountsEntitySchema),
          ...standardErrors(),
        },
      },
    )
    .get(
      '/users/owner',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)

        return { owner: await users.getOwner() }
      },
      {
        response: {
          200: OwnerProfileResponseSchema,
          ...publicErrors(),
        },
      },
    )
    .get(
      '/users/:id/accounts',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)
        await requireAuthenticated(auth, ctx.request, ADMIN_ROLES)

        return await users.getAccounts(ctx.params.id)
      },
      {
        params: t.Object({ id: t.String() }),
        response: {
          200: t.Array(UserAccountEntity),
          ...standardErrors(),
        },
      },
    )
    .get(
      '/users/:id',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)
        await requireAuthenticated(auth, ctx.request, ADMIN_ROLES)

        const user = await users.getById(ctx.params.id)
        if (!user) throw new NotFoundError(`User ${ctx.params.id} not found`)

        return user
      },
      {
        params: t.Object({ id: t.String() }),
        response: {
          200: UserEntity,
          ...standardErrors(),
        },
      },
    )
    .delete(
      '/users/:id',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAuthenticated(auth, ctx.request, ADMIN_ROLES)
        ctx.set.status = 204

        await users.remove(ctx.params.id)
      },
      {
        params: t.Object({ id: t.String() }),
        response: {
          204: t.Void(),
          ...standardErrors(),
        },
      },
    )
    .post(
      '/users/:id/merge',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        const admin = await requireAuthenticated(auth, ctx.request, ADMIN_ROLES)
        ctx.set.status = 201

        const result = await users.merge(ctx.params.id, ctx.body.sourceUserId)
        if (admin.id === ctx.params.id && users.issueToken) {
          const freshToken = await users.issueToken(admin.id)
          if (freshToken) {
            ctx.set.headers['set-cookie'] = serializeTokenCookie(freshToken, { production })
          }
        }

        return result
      },
      {
        params: t.Object({ id: t.String() }),
        body: MergeUsersDto,
        response: {
          201: MergeUsersResultEntity,
          ...standardErrors(),
        },
      },
    )
}

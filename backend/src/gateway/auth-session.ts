import { isAvatarFrameId } from '@gmdb/contract'
import { Elysia, t } from 'elysia'
import {
  type Authenticator,
  type GatewayUser,
  readCookie,
  requireAuthenticated,
  resolveUser,
  UserEntity,
} from '@backend/gateway/auth'
import {
  ACCOUNT_MERGE_COOKIE,
  clearAccountMergeCookie,
  clearTokenCookies,
  serializeTokenCookie,
} from '@backend/gateway/cookies'
import { publicErrors, standardErrors } from '@backend/gateway/errors'
import {
  AccountPlatform as AccountPlatformSchema,
  SuccessResponseDTO,
} from '@backend/gateway/models'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { UserAccountEntity, type UserAccount } from '@backend/gateway/users'
import { BadRequestError } from '@backend/utils/errors'
import { RATE_LIMITS } from '@backend/utils/rate-limits'
import type { AccountPlatform } from '@gmdb/contract'

const MAX_AVATAR_BYTES = 5 * 1024 * 1024

const UpdateNicknameDTO = t.Object({
  login: t.String({ minLength: 2, maxLength: 32 }),
})

const CustomizationEntity = t.Object({
  avatarFrameId: t.Nullable(t.String()),
  unlockedAvatarFrameIds: t.Array(t.String()),
})

const CustomizationUpdateDTO = t.Object({
  avatarFrameId: t.Optional(t.Union([t.String(), t.Null()])),
})

export interface CustomizationUpdateInput {
  avatarFrameId?: string | null | undefined
}

export type GatewayCustomization = typeof CustomizationEntity.static

export interface AuthSessionPort {
  getAccounts(userId: string): Promise<UserAccount[]>
  unlinkAccount(userId: string, platform: AccountPlatform): Promise<boolean | void>
  issueToken?(userId: string): Promise<string | null>
  updateLogin(userId: string, login: string): Promise<GatewayUser>
  getCustomization(userId: string): Promise<GatewayCustomization>
  updateCustomization(userId: string, data: CustomizationUpdateInput): Promise<GatewayUser>
  deleteUser(userId: string): Promise<void>
  revokeSessions?(userId: string): Promise<void>
  cancelPendingMerge?(userId: string, token: string): Promise<void>
  uploadAvatar(userId: string, buffer: Buffer): Promise<GatewayUser>
  deleteAvatar(userId: string): Promise<GatewayUser>
}

export interface AuthSessionRouteDeps {
  authSession: AuthSessionPort
  auth: Authenticator
  rateLimit: RateLimiter
  production?: boolean
}

export function authSessionRoutes({
  authSession,
  auth,
  rateLimit,
  production = false,
}: AuthSessionRouteDeps) {
  const limit = rateLimitGuard(rateLimit)
  const requireSession = async (request: Request) => await requireAuthenticated(auth, request)

  return new Elysia({ name: 'auth-session' })
    .get(
      '/auth/accounts',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)

        return await authSession.getAccounts((await requireSession(ctx.request)).id)
      },
      {
        response: {
          200: t.Array(UserAccountEntity),
          ...standardErrors(),
        },
      },
    )
    .delete(
      '/auth/accounts/:platform',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        const user = await requireSession(ctx.request)

        const unlinked = await authSession.unlinkAccount(user.id, ctx.params.platform)
        if (unlinked && authSession.issueToken) {
          const freshToken = await authSession.issueToken(user.id)
          if (freshToken) {
            ctx.set.headers['set-cookie'] = serializeTokenCookie(freshToken, { production })
          }
        }

        return { success: true }
      },
      {
        params: t.Object({
          platform: AccountPlatformSchema,
        }),
        response: {
          200: SuccessResponseDTO,
          ...standardErrors(),
        },
      },
    )
    .patch(
      '/auth/me',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        const user = await requireSession(ctx.request)

        return await authSession.updateLogin(user.id, ctx.body.login)
      },
      {
        body: UpdateNicknameDTO,
        response: {
          200: UserEntity,
          ...standardErrors(),
        },
      },
    )
    .get(
      '/auth/me/customization',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)
        const user = await requireSession(ctx.request)

        return await authSession.getCustomization(user.id)
      },
      {
        response: {
          200: CustomizationEntity,
          ...standardErrors(),
        },
      },
    )
    .patch(
      '/auth/me/customization',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        const user = await requireSession(ctx.request)
        const body = ctx.body

        if (typeof body.avatarFrameId === 'string' && !isAvatarFrameId(body.avatarFrameId)) {
          throw new BadRequestError('Неизвестная рамка аватара')
        }

        return await authSession.updateCustomization(user.id, {
          avatarFrameId: body.avatarFrameId,
        })
      },
      {
        body: CustomizationUpdateDTO,
        response: {
          200: UserEntity,
          ...standardErrors(),
        },
      },
    )
    .delete(
      '/auth/me',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        const user = await requireSession(ctx.request)

        const mergeToken = readCookie(ctx.request.headers.get('cookie'), ACCOUNT_MERGE_COOKIE)
        if (mergeToken) {
          await authSession.cancelPendingMerge?.(user.id, mergeToken)
        }
        await authSession.deleteUser(user.id)
        ctx.set.headers['set-cookie'] = [
          ...clearTokenCookies(production),
          clearAccountMergeCookie(production),
        ]

        return { success: true }
      },
      {
        response: {
          200: SuccessResponseDTO,
          ...standardErrors(),
        },
      },
    )
    .post(
      '/auth/logout',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.auth)
        const user = await resolveUser(auth, ctx.request)
        if (user) {
          const mergeToken = readCookie(ctx.request.headers.get('cookie'), ACCOUNT_MERGE_COOKIE)
          if (mergeToken) {
            await authSession.cancelPendingMerge?.(user.id, mergeToken)
          }
          await authSession.revokeSessions?.(user.id)
        }
        ctx.set.headers['set-cookie'] = [
          ...clearTokenCookies(production),
          clearAccountMergeCookie(production),
        ]
        return undefined
      },
      {
        response: {
          200: t.Void(),
          ...publicErrors(),
        },
      },
    )
    .post(
      '/auth/me/avatar',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        const user = await requireSession(ctx.request)

        let form: FormData
        try {
          form = await ctx.request.formData()
        } catch {
          throw new BadRequestError('Malformed multipart request')
        }

        const file = form.get('file')
        if (!(file instanceof File)) throw new BadRequestError('No file provided')
        if (!file.type.startsWith('image/')) {
          throw new BadRequestError('Only image files are allowed')
        }
        if (file.size > MAX_AVATAR_BYTES) throw new BadRequestError('File too large')

        return await authSession.uploadAvatar(user.id, Buffer.from(await file.arrayBuffer()))
      },
      {
        body: t.Object({ file: t.Optional(t.File()) }),
        parse: () => ({}),
        response: {
          200: UserEntity,
          ...standardErrors(),
        },
      },
    )
    .delete(
      '/auth/me/avatar',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        const user = await requireSession(ctx.request)

        return await authSession.deleteAvatar(user.id)
      },
      {
        response: {
          200: UserEntity,
          ...standardErrors(),
        },
      },
    )
}

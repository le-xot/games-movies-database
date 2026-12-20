import { isAvatarFrameId } from '@gmdb/contract'
import { Elysia, t } from 'elysia'
import {
  authModels,
  type Authenticator,
  type GatewayUser,
  requireAuthenticated,
  resolveUser,
} from '@backend/gateway/auth'
import { clearCookie, serializeCookie } from '@backend/gateway/cookies'
import { standardErrors, apiErrorModels } from '@backend/gateway/errors'
import {
  AccountPlatform as AccountPlatformSchema,
  accountEnumModels,
  commonModels,
} from '@backend/gateway/models'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { userModels, type UserAccount } from '@backend/gateway/users'
import { BadRequestError } from '@backend/utils/errors'
import { RATE_LIMITS } from '@backend/utils/rate-limits'
import type { AccountPlatform } from '@gmdb/contract'

const MAX_AVATAR_BYTES = 5 * 1024 * 1024
const SESSION_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60

const avatarFrameIdSchema = t.Nullable(t.String())

export const authSessionModels = {
  UpdateNicknameDTO: t.Object({
    login: t.String({ minLength: 2, maxLength: 32 }),
  }),
  // Что выбрано и что уже открыто: заблокированные рамки фронт показывает
  // с замком, поэтому список открытых едет вместе с выбором.
  CustomizationEntity: t.Object({
    avatarFrameId: avatarFrameIdSchema,
    unlockedAvatarFrameIds: t.Array(t.String()),
  }),
  // Отсутствие поля — «не менять», `null` — «сбросить». Id проверяются по
  // каталогу `@gmdb/contract` уже в роуте: `string` ещё ничего не гарантирует.
  CustomizationUpdateDTO: t.Object({
    avatarFrameId: t.Optional(t.Union([t.String(), t.Null()])),
  }),
}

export interface CustomizationUpdateInput {
  avatarFrameId?: string | null | undefined
}

export type GatewayCustomization = typeof authSessionModels.CustomizationEntity.static

export interface AuthSessionPort {
  getAccounts(userId: string): Promise<UserAccount[]>
  unlinkAccount(userId: string, platform: AccountPlatform): Promise<boolean | void>
  issueToken?(userId: string): Promise<string | null>
  updateLogin(userId: string, login: string): Promise<GatewayUser>
  getCustomization(userId: string): Promise<GatewayCustomization>
  updateCustomization(userId: string, data: CustomizationUpdateInput): Promise<GatewayUser>
  deleteUser(userId: string): Promise<void>
  revokeSessions?(userId: string): Promise<void>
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
  const clearTokenCookies = () =>
    production
      ? [
          clearCookie('token', { httpOnly: true, secure: true, sameSite: 'lax' }),
          clearCookie('token', {
            httpOnly: true,
            secure: true,
            sameSite: 'none',
            partitioned: true,
          }),
        ]
      : clearCookie('token', { httpOnly: true, sameSite: 'lax' })

  const requireSession = async (request: Request) => await requireAuthenticated(auth, request)

  return new Elysia({ name: 'auth-session' })
    .model({
      ...apiErrorModels,
      ...authModels,
      ...accountEnumModels,
      ...userModels,
      ...authSessionModels,
      ...commonModels,
    })
    .get(
      '/auth/accounts',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)

        return await authSession.getAccounts((await requireSession(ctx.request)).id)
      },
      {
        response: {
          200: t.Array(userModels.UserAccountEntity),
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
            ctx.set.headers['set-cookie'] = serializeCookie('token', freshToken, {
              httpOnly: true,
              sameSite: 'lax',
              secure: production,
              path: '/',
              maxAge: SESSION_TOKEN_TTL_SECONDS,
            })
          }
        }

        return { success: true }
      },
      {
        params: t.Object({
          platform: AccountPlatformSchema,
        }),
        response: {
          200: 'SuccessResponseDTO' as const,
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
        body: 'UpdateNicknameDTO' as const,
        response: {
          200: 'UserEntity' as const,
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
          200: 'CustomizationEntity' as const,
          ...standardErrors(),
        },
      },
    )
    .patch(
      '/auth/me/customization',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        const user = await requireSession(ctx.request)
        const body = ctx.body as CustomizationUpdateInput

        // Проверка по каталогу, а не только по типу: неизвестный/устаревший id
        // не должен доехать до БД.
        if (typeof body.avatarFrameId === 'string' && !isAvatarFrameId(body.avatarFrameId)) {
          throw new BadRequestError('Неизвестная рамка аватара')
        }

        return await authSession.updateCustomization(user.id, {
          avatarFrameId: body.avatarFrameId,
        })
      },
      {
        body: 'CustomizationUpdateDTO' as const,
        response: {
          200: 'UserEntity' as const,
          ...standardErrors(),
        },
      },
    )
    .delete(
      '/auth/me',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        const user = await requireSession(ctx.request)

        await authSession.deleteUser(user.id)
        ctx.set.headers['set-cookie'] = clearTokenCookies()

        return { success: true }
      },
      {
        response: {
          200: 'SuccessResponseDTO' as const,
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
          await authSession.revokeSessions?.(user.id)
        }
        ctx.set.headers['set-cookie'] = clearTokenCookies()
        // Именно `undefined`: `null` не проходит схему `t.Void()` и даёт 422.
        return undefined
      },
      {
        response: {
          200: t.Void(),
          ...standardErrors(),
        },
      },
    )
    .post(
      '/auth/me/avatar',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        const user = await requireSession(ctx.request)

        // Elysia уже разобрала multipart в `ctx.body`: request.formData() здесь
        // бросает «Body already used».
        const file = ctx.body.file
        if (!(file instanceof File)) throw new BadRequestError('No file provided')
        if (!file.type.startsWith('image/')) {
          throw new BadRequestError('Only image files are allowed')
        }
        if (file.size > MAX_AVATAR_BYTES) throw new BadRequestError('File too large')

        return await authSession.uploadAvatar(user.id, Buffer.from(await file.arrayBuffer()))
      },
      {
        // Файл необязателен в схеме (как было в Nest), но без него — 400.
        body: t.Object({ file: t.Optional(t.File()) }),
        response: {
          200: 'UserEntity' as const,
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
          200: 'UserEntity' as const,
          ...standardErrors(),
        },
      },
    )
}

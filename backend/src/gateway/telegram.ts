import { Elysia, t } from 'elysia'
import { type Authenticator, requireAuthenticated, USER_ROLES } from '@backend/gateway/auth'
import { standardErrors } from '@backend/gateway/errors'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { UnauthorizedError } from '@backend/utils/errors'
import { RATE_LIMITS } from '@backend/utils/rate-limits'
import { secretsMatch } from '@backend/utils/secrets'

const TelegramWebhookAck = t.Object({ ok: t.Literal(true) })
const TelegramNotificationLinkDTO = t.Object({ url: t.String() })
const TelegramNotificationDeleteDTO = t.Object({ ok: t.Boolean() })

export const telegramWebhookModels = {
  TelegramWebhookAck,
  TelegramNotificationLinkDTO,
  TelegramNotificationDeleteDTO,
}

export interface TelegramWebhookPort {
  getWebhookSecret(): string | null
  handleUpdate(update: unknown): Promise<void>
}

export interface TelegramNotificationsPort {
  createLink(userId: string): Promise<{ url: string }>
  disconnect(userId: string): Promise<void>
}

export interface TelegramWebhookRouteDeps {
  telegramWebhook: TelegramWebhookPort
  telegramNotifications: TelegramNotificationsPort
  auth: Authenticator
  rateLimit: RateLimiter
}

/**
 * Вебхук Telegram Bot API и единое подключение Telegram-чата к аккаунту
 * для всех уведомлений (Вордли, Погода).
 */
export function telegramWebhookRoutes({
  telegramWebhook,
  telegramNotifications,
  auth,
  rateLimit,
}: TelegramWebhookRouteDeps) {
  const limit = rateLimitGuard(rateLimit)

  return new Elysia({ name: 'telegram-webhook' })
    .post(
      '/telegram/webhook',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)

        const expected = telegramWebhook.getWebhookSecret()
        const header = ctx.request.headers.get('x-telegram-bot-api-secret-token') ?? undefined

        if (!expected || !secretsMatch(header, expected)) {
          throw new UnauthorizedError()
        }

        await telegramWebhook.handleUpdate(ctx.body ?? {})

        return { ok: true as const }
      },
      {
        response: {
          200: TelegramWebhookAck,
          ...standardErrors(),
        },
      },
    )
    .post(
      '/telegram/notifications/link',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        const user = await requireAuthenticated(auth, ctx.request, USER_ROLES)
        ctx.set.status = 201

        return await telegramNotifications.createLink(user.id)
      },
      {
        response: {
          201: TelegramNotificationLinkDTO,
          ...standardErrors(),
        },
      },
    )
    .delete(
      '/telegram/notifications',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        const user = await requireAuthenticated(auth, ctx.request, USER_ROLES)

        await telegramNotifications.disconnect(user.id)

        return { ok: true }
      },
      {
        response: {
          200: TelegramNotificationDeleteDTO,
          ...standardErrors(),
        },
      },
    )
}

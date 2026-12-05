import { authModels, type Authenticator, requireAuthenticated } from '@backend/gateway/auth'
import { apiErrorModels, standardErrors } from '@backend/gateway/errors'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { UnauthorizedError } from '@backend/utils/errors'
import { RATE_LIMITS } from '@backend/utils/rate-limits'
import { secretsMatch } from '@backend/utils/secrets'
import { UserRole } from '@gmdb/contract'
import { Elysia, t } from 'elysia'

export const telegramWebhookModels = {
  TelegramWebhookAck: t.Object({ ok: t.Literal(true) }),
  TelegramNotificationLinkDTO: t.Object({ url: t.String() }),
  TelegramNotificationDeleteDTO: t.Object({ ok: t.Boolean() }),
}

export interface TelegramWebhookPort {
  /** Секрет из `TELEGRAM_BOT_WEBHOOK_SECRET`; `null` — вебхук выключен. */
  getWebhookSecret(): string | null
  /** Разбор апдейта. Ошибки не пробрасываются: Telegram иначе зациклит доставку. */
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

const USER_ROLES = [UserRole.USER, UserRole.ADMIN] as const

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
    .model({ ...apiErrorModels, ...authModels, ...telegramWebhookModels })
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
          200: 'TelegramWebhookAck' as const,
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
          201: 'TelegramNotificationLinkDTO' as const,
          ...standardErrors(),
        },
      },
    )
    .delete(
      '/telegram/notifications',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)
        const user = await requireAuthenticated(auth, ctx.request, USER_ROLES)

        await telegramNotifications.disconnect(user.id)

        return { ok: true }
      },
      {
        response: {
          200: 'TelegramNotificationDeleteDTO' as const,
          ...standardErrors(),
        },
      },
    )
}

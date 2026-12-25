import { randomBytes } from 'node:crypto'
import { AccountPlatform } from '@backend/enums'
import { ServiceUnavailableError } from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'
import { redisSend } from '@backend/utils/redis'
import type { DrizzleTelegramChatRepository } from '@backend/modules/telegram/repositories/drizzle-telegram-chat.repository'
import type { TelegramNotificationChatRecord } from '@backend/modules/telegram/repositories/drizzle-telegram-chat.repository'
import type { TelegramBotService } from '@backend/modules/telegram/telegram-bot.service'
import type { TelegramCommandContext } from '@backend/modules/telegram/telegram-bot.types'
import type { UserService } from '@backend/modules/user/user.service'
import type { RedisClient } from 'bun'

export const TELEGRAM_LINK_KEY_PREFIX = 'telegram:notify:link'
export const TELEGRAM_LINK_TTL_SECONDS = 600
export const TELEGRAM_START_PAYLOAD_PREFIX = 'notify_'
const LEGACY_WORDLE_START_PREFIX = 'wordle_'

export interface TelegramLinkConfig {
  appPublicUrl: string
}

type ConnectedListener = (userId: string) => void | Promise<void>

/**
 * Единая привязка Telegram-чата к аккаунту сайта для всех рассылок (Вордли, Погода).
 *
 * Подключение происходит либо через deep-link `/start notify_<token>` из модалки
 * аккаунта, либо автоматически, если пользователь уже привязал Telegram OIDC.
 */
export class TelegramLinkService {
  private readonly logger = new Logger(TelegramLinkService.name)
  private readonly appPublicUrl: string
  private readonly connectedListeners: ConnectedListener[] = []

  constructor(
    private readonly telegram: TelegramBotService,
    private readonly chats: DrizzleTelegramChatRepository,
    private readonly users: UserService,
    private readonly redis: RedisClient,
    config: TelegramLinkConfig,
  ) {
    this.appPublicUrl = config.appPublicUrl
    telegram.registerStartHandler((context) => this.handleStartToken(context))
  }

  isAvailable(): boolean {
    return this.telegram.isConfigured()
  }

  onConnected(listener: ConnectedListener): void {
    this.connectedListeners.push(listener)
  }

  async getChatByUserId(userId: string): Promise<TelegramNotificationChatRecord | null> {
    return await this.chats.findByUserId(userId)
  }

  async getChatByChatId(chatId: string): Promise<TelegramNotificationChatRecord | null> {
    return await this.chats.findByChatId(chatId)
  }

  async createLink(userId: string): Promise<{ url: string }> {
    if (!this.telegram.isConfigured()) {
      throw new ServiceUnavailableError('Уведомления недоступны')
    }
    const username = await this.telegram.getBotUsername()
    if (!username) {
      throw new ServiceUnavailableError('Не удалось получить имя бота')
    }

    const token = randomBytes(32).toString('base64url')
    try {
      await redisSend(this.redis, 'SET', [
        `${TELEGRAM_LINK_KEY_PREFIX}:${token}`,
        userId,
        'EX',
        String(TELEGRAM_LINK_TTL_SECONDS),
      ])
    } catch (error) {
      this.logger.warn(`Redis unavailable while creating Telegram link: ${String(error)}`)
      throw new ServiceUnavailableError('Не удалось создать ссылку, попробуйте позже')
    }

    return { url: `https://t.me/${username}?start=${TELEGRAM_START_PAYLOAD_PREFIX}${token}` }
  }

  async disconnect(userId: string): Promise<void> {
    await this.chats.deleteByUserId(userId)
  }

  async bindChat(
    userId: string,
    chatId: string,
    telegramUsername: string | null,
  ): Promise<TelegramNotificationChatRecord> {
    return await this.chats.upsert({ userId, chatId, telegramUsername })
  }

  /**
   * Read-only поиск пользователя по чату или привязанному Telegram OIDC-аккаунту.
   * Не создаёт запись в `telegram_notification_chats`, чтобы команды вне подписок
   * не включали уведомления заново после явного отключения.
   */
  async resolveUserId(input: { chatId: string; fromId: string }): Promise<string | null> {
    const existing = await this.chats.findByChatId(input.chatId)
    if (existing) return existing.userId
    if (!input.fromId) return null
    const user = await this.users.getUserByPlatformId(AccountPlatform.TELEGRAM, input.fromId)
    return user?.id ?? null
  }

  /**
   * Находит владельца чата: сначала по сохранённой привязке, затем по Telegram OIDC
   * (`user_accounts`) с автоматическим сохранением чата.
   */
  async resolveOrBindUser(input: {
    chatId: string
    fromId: string
    username: string | null
  }): Promise<TelegramNotificationChatRecord | null> {
    const existing = await this.chats.findByChatId(input.chatId)
    if (existing) {
      if (input.username && existing.telegramUsername !== input.username) {
        return await this.chats.upsert({
          userId: existing.userId,
          chatId: existing.chatId,
          telegramUsername: input.username,
        })
      }
      return existing
    }

    if (!input.fromId) return null
    const user = await this.users.getUserByPlatformId(AccountPlatform.TELEGRAM, input.fromId)
    if (!user) return null

    return await this.chats.upsert({
      userId: user.id,
      chatId: input.chatId,
      telegramUsername: input.username,
    })
  }

  async sendConnectRequired(chatId: string): Promise<void> {
    await this.telegram.sendMessage(
      chatId,
      'Сначала привяжи этот чат к аккаунту на сайте — в настройках профиля в разделе «Уведомления».',
      { text: 'Открыть сайт', url: this.appPublicUrl },
    )
  }

  private async handleStartToken(context: TelegramCommandContext): Promise<boolean> {
    const payload = context.payload
    if (!payload) return false

    let token: string | null = null
    if (payload.startsWith(TELEGRAM_START_PAYLOAD_PREFIX)) {
      token = payload.slice(TELEGRAM_START_PAYLOAD_PREFIX.length)
    } else if (payload.startsWith(LEGACY_WORDLE_START_PREFIX)) {
      token = payload.slice(LEGACY_WORDLE_START_PREFIX.length)
    } else {
      return false
    }

    const userId = await this.consumeLinkToken(token)
    const user = userId ? await this.users.getUserById(userId) : null
    if (!user) {
      await this.telegram.sendMessage(
        context.chatId,
        'Ссылка устарела — сгенерируй новую в настройках аккаунта.',
      )
      return true
    }

    await this.bindChat(user.id, context.chatId, context.username)
    for (const listener of this.connectedListeners) {
      try {
        await listener(user.id)
      } catch (error) {
        this.logger.warn(`Telegram link handler error: ${String(error)}`)
      }
    }

    await this.telegram.sendMessage(
      context.chatId,
      'Telegram подключён! Настроить напоминания про Вордли и ежедневный прогноз погоды (/weather) можно в профиле на сайте или прямо здесь.',
    )
    return true
  }

  private async consumeLinkToken(token: string): Promise<string | null> {
    if (!token) return null
    try {
      const value = await redisSend(this.redis, 'GETDEL', [`${TELEGRAM_LINK_KEY_PREFIX}:${token}`])
      if (typeof value === 'string' && value.length > 0) return value
      // Поддержка ссылок, созданных до обновления на общий префикс.
      const legacy = await redisSend(this.redis, 'GETDEL', [`wordle:notify:link:${token}`])
      return typeof legacy === 'string' && legacy.length > 0 ? legacy : null
    } catch (error) {
      this.logger.warn(`Redis unavailable while verifying Telegram link token: ${String(error)}`)
      return null
    }
  }
}

import { randomBytes } from 'node:crypto'
import { AccountPlatform, WordleGameStatus } from '@backend/enums'
import { TelegramBotService } from '@backend/modules/telegram/telegram-bot.service'
import { UserService } from '@backend/modules/user/user.service'
import {
  DrizzleWordleNotificationRepository,
  type WordleNotificationSubscriptionRecord,
} from '@backend/modules/wordle/repositories/drizzle-wordle-notification.repository'
import {
  OPEN_SITE_BUTTON_TEXT,
  buildConnectedText,
  buildConnectRequiredText,
  buildEveningText,
  buildMorningText,
  buildPlayButton,
} from '@backend/modules/wordle/wordle-notification.messages'
import {
  formatSlotTime,
  minutesToSlotTime,
  moscowMinutesOfDay,
  parseSlotTime,
  pickCatchUpSlot,
  resolveSlots,
  resolveUserSlots,
  slotTimeToMinutes,
  type SlotName,
  type Slots,
} from '@backend/modules/wordle/wordle-notification.schedule'
import { getMoscowDateKey } from '@backend/modules/wordle/wordle.date'
import { computeWordleStats } from '@backend/modules/wordle/wordle.stats'
import { BadRequestError, NotFoundError, ServiceUnavailableError } from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'
import type { TelegramCommandContext } from '@backend/modules/telegram/telegram-bot.types'
import type {
  WordleNotificationLink,
  WordleNotificationStatus,
  WordleNotificationUpdate,
} from '@backend/modules/wordle/entities/wordle-notification.entity'
import type { RedisClient } from 'bun'

const DAY_MS = 24 * 60 * 60 * 1000
export const DEDUP_TTL_SECONDS = 259_200
export const DEDUP_KEY_PREFIX = 'wordle:notify'
export const LINK_KEY_PREFIX = 'wordle:notify:link'
export const LINK_TTL_SECONDS = 600
/**
 * Префикс deep-link payload: `/start wordle_<token>`.
 *
 * Payload из `t.me/<bot>?start=...` непрозрачен, поэтому каждая фича метит
 * свои ссылки — иначе два обработчика `/start` будут драться за один payload.
 */
export const START_PAYLOAD_PREFIX = 'wordle_'

export interface WordleNotificationConfig {
  appPublicUrl: string
  morningRaw: string | null
  eveningRaw: string | null
}

export interface WordleNotificationRecipient {
  userId: string
  chatId: string
  streak: number
  slot: SlotName
}

interface ScheduledTarget {
  subscription: WordleNotificationSubscriptionRecord
  slot: SlotName
}

export class WordleNotificationService {
  private readonly logger = new Logger(WordleNotificationService.name)
  private readonly appPublicUrl: string
  private readonly defaultSlots: Slots

  constructor(
    private readonly telegram: TelegramBotService,
    private readonly notifications: DrizzleWordleNotificationRepository,
    private readonly users: UserService,
    private readonly redis: RedisClient,
    config: WordleNotificationConfig,
  ) {
    this.appPublicUrl = config.appPublicUrl
    this.defaultSlots = resolveSlots(config.morningRaw, config.eveningRaw, (message) =>
      this.logger.warn(message),
    )
    telegram.registerCommand('wordle_notification', 'Включить напоминания про Вордли', (context) =>
      this.handleSubscribe(context),
    )
    telegram.registerCommand(
      'wordle_notification_off',
      'Выключить напоминания про Вордли',
      (context) => this.handleUnsubscribe(context.chatId),
    )
    telegram.registerStartHandler((context) => this.handleStartToken(context))
  }

  /** Ежеминутный тик от общего `Scheduler`. */
  async runTick(now: Date = new Date()): Promise<void> {
    await this.runAtMinute(moscowMinutesOfDay(now), now)
  }

  async runAtMinute(targetMinutes: number, now: Date = new Date()): Promise<void> {
    const subscriptions = await this.notifications.findAll()
    const targets: ScheduledTarget[] = []

    for (const subscription of subscriptions) {
      const slots = resolveUserSlots(
        subscription.morningTime,
        subscription.eveningTime,
        this.defaultSlots,
      )
      if (subscription.morningEnabled && slotTimeToMinutes(slots.morning) === targetMinutes) {
        targets.push({ subscription, slot: 'morning' })
      }
      if (subscription.eveningEnabled && slotTimeToMinutes(slots.evening) === targetMinutes) {
        targets.push({ subscription, slot: 'evening' })
      }
    }

    const label = formatSlotTime(minutesToSlotTime(targetMinutes))
    await this.dispatchTargets(targets, now, `минута ${label}`)
  }

  async runCatchUp(now: Date = new Date()): Promise<void> {
    const subscriptions = await this.notifications.findAll()
    const targets: ScheduledTarget[] = []

    for (const subscription of subscriptions) {
      const slots = resolveUserSlots(
        subscription.morningTime,
        subscription.eveningTime,
        this.defaultSlots,
      )
      const slot = pickCatchUpSlot(now, slots)
      if (!slot) continue
      const enabled = slot === 'morning' ? subscription.morningEnabled : subscription.eveningEnabled
      if (enabled) targets.push({ subscription, slot })
    }

    await this.dispatchTargets(targets, now, 'catch-up')
  }

  private async dispatchTargets(
    targets: ScheduledTarget[],
    now: Date,
    label: string,
  ): Promise<void> {
    const today = getMoscowDateKey(now)
    const yesterday = getMoscowDateKey(new Date(now.getTime() - DAY_MS))
    const recipients = await this.collectRecipients(targets, today, yesterday)

    if (recipients.length === 0) {
      this.logger.debug(`Прогон «${label}» (${today}): получателей нет`)
      return
    }

    const results = await Promise.allSettled(
      recipients.map((recipient) => this.sendTo(recipient, today)),
    )
    const sent = results.filter((result) => result.status === 'fulfilled' && result.value).length
    const failed = results.filter((result) => result.status === 'rejected').length
    this.logger.log(
      `Прогон «${label}» (${today}): получателей ${recipients.length}, отправлено ${sent}, ошибок ${failed}`,
    )
  }

  private async collectRecipients(
    targets: ScheduledTarget[],
    today: string,
    yesterday: string,
  ): Promise<WordleNotificationRecipient[]> {
    if (targets.length === 0) return []

    const [winners, finishedToday] = await Promise.all([
      this.notifications.findUserIdsWonOnDate(yesterday),
      this.notifications.findUserIdsFinishedOnDate(today),
    ])
    const winnerIds = new Set(winners)
    const finishedIds = new Set(finishedToday)
    const candidates = targets.filter(
      ({ subscription }) =>
        winnerIds.has(subscription.userId) && !finishedIds.has(subscription.userId),
    )
    if (candidates.length === 0) return []

    const uniqueUserIds = [...new Set(candidates.map(({ subscription }) => subscription.userId))]
    const games = await this.notifications.findFinishedGamesByUserIds(uniqueUserIds)
    const gamesByUser = new Map<
      string,
      { date: string; status: WordleGameStatus; attempts: number }[]
    >()
    for (const game of games) {
      const list = gamesByUser.get(game.userId) ?? []
      list.push({ date: game.date, status: game.status, attempts: game.guesses.length })
      gamesByUser.set(game.userId, list)
    }

    const recipients: WordleNotificationRecipient[] = []
    for (const { subscription, slot } of candidates) {
      const streak = computeWordleStats(
        gamesByUser.get(subscription.userId) ?? [],
        today,
      ).currentStreak
      if (streak > 0) {
        recipients.push({
          userId: subscription.userId,
          chatId: subscription.chatId,
          streak,
          slot,
        })
      }
    }
    return recipients
  }

  private async sendTo(recipient: WordleNotificationRecipient, today: string): Promise<boolean> {
    const key = this.dedupKey(recipient.slot, today, recipient.userId)
    if (!(await this.claimSend(key))) return false

    const text =
      recipient.slot === 'morning'
        ? buildMorningText(recipient.streak)
        : buildEveningText(recipient.streak)

    let ok = false
    try {
      ok = await this.telegram.sendMessage(
        recipient.chatId,
        text,
        buildPlayButton(this.appPublicUrl),
      )
    } catch (error) {
      await this.releaseClaim(key)
      throw error
    }

    if (!ok) await this.releaseClaim(key)
    return ok
  }

  private dedupKey(slot: SlotName, date: string, userId: string): string {
    return `${DEDUP_KEY_PREFIX}:${slot}:${date}:${userId}`
  }

  /**
   * Атомарный захват слота через `SET ... NX`: при двух репликах на время
   * zero-downtime деплоя только одна получит `'OK'` и отправит сообщение.
   * При недоступном Redis — fail-open, чтобы напоминания не пропадали.
   */
  private async claimSend(key: string): Promise<boolean> {
    try {
      const result = await this.redis.send('SET', [key, '1', 'EX', String(DEDUP_TTL_SECONDS), 'NX'])
      return result === 'OK'
    } catch (error) {
      this.logger.warn(`Redis недоступен, дедуп пропущен: ${String(error)}`)
      return true
    }
  }

  private async releaseClaim(key: string): Promise<void> {
    try {
      await this.redis.send('DEL', [key])
    } catch (error) {
      this.logger.warn(`Redis недоступен, снятие отметки отправки пропущено: ${String(error)}`)
    }
  }

  async createLink(userId: string): Promise<WordleNotificationLink> {
    if (!this.telegram.isConfigured()) {
      throw new ServiceUnavailableError('Уведомления недоступны')
    }
    const username = await this.telegram.getBotUsername()
    if (!username) {
      throw new ServiceUnavailableError('Не удалось получить имя бота')
    }
    const token = randomBytes(32).toString('base64url')
    try {
      await this.redis.send('SET', [
        `${LINK_KEY_PREFIX}:${token}`,
        userId,
        'EX',
        String(LINK_TTL_SECONDS),
      ])
    } catch (error) {
      this.logger.warn(`Redis недоступен при создании ссылки: ${String(error)}`)
      throw new ServiceUnavailableError('Не удалось создать ссылку, попробуйте позже')
    }
    return { url: `https://t.me/${username}?start=${START_PAYLOAD_PREFIX}${token}` }
  }

  async getStatus(userId: string): Promise<WordleNotificationStatus> {
    const subscription = await this.notifications.findByUserId(userId)
    return this.toStatus(subscription)
  }

  async updateSettings(
    userId: string,
    input: WordleNotificationUpdate,
  ): Promise<WordleNotificationStatus> {
    const existing = await this.notifications.findByUserId(userId)
    if (!existing) throw new NotFoundError('Подписка не найдена')

    const parsedMorning =
      input.morningTime !== undefined ? parseSlotTime(input.morningTime) : undefined
    if (input.morningTime !== undefined && !parsedMorning) {
      throw new BadRequestError('Некорректный формат времени (ЧЧ:ММ)')
    }

    const parsedEvening =
      input.eveningTime !== undefined ? parseSlotTime(input.eveningTime) : undefined
    if (input.eveningTime !== undefined && !parsedEvening) {
      throw new BadRequestError('Некорректный формат времени (ЧЧ:ММ)')
    }

    if (parsedMorning || parsedEvening) {
      const currentSlots = resolveUserSlots(
        existing.morningTime,
        existing.eveningTime,
        this.defaultSlots,
      )
      const nextMorning = parsedMorning ?? currentSlots.morning
      const nextEvening = parsedEvening ?? currentSlots.evening
      if (slotTimeToMinutes(nextMorning) >= slotTimeToMinutes(nextEvening)) {
        throw new BadRequestError('Утреннее напоминание должно быть раньше вечернего')
      }
    }

    const updated = await this.notifications.updateSettings(userId, {
      morningEnabled: input.morningEnabled,
      eveningEnabled: input.eveningEnabled,
      morningTime: parsedMorning ? formatSlotTime(parsedMorning) : undefined,
      eveningTime: parsedEvening ? formatSlotTime(parsedEvening) : undefined,
    })
    if (!updated) throw new NotFoundError('Подписка не найдена')

    return this.toStatus(updated)
  }

  async disconnect(userId: string): Promise<void> {
    await this.notifications.deleteByUserId(userId)
  }

  private toStatus(
    subscription: WordleNotificationSubscriptionRecord | null,
  ): WordleNotificationStatus {
    const slots = subscription
      ? resolveUserSlots(subscription.morningTime, subscription.eveningTime, this.defaultSlots)
      : this.defaultSlots
    return {
      available: this.telegram.isConfigured(),
      connected: Boolean(subscription),
      telegramUsername: subscription?.telegramUsername ?? null,
      morningEnabled: subscription?.morningEnabled ?? true,
      eveningEnabled: subscription?.eveningEnabled ?? true,
      morningTime: formatSlotTime(slots.morning),
      eveningTime: formatSlotTime(slots.evening),
    }
  }

  private async handleSubscribe(context: TelegramCommandContext): Promise<void> {
    const user = context.fromId
      ? await this.users.getUserByPlatformId(AccountPlatform.TELEGRAM, context.fromId)
      : null
    if (!user) {
      await this.telegram.sendMessage(context.chatId, buildConnectRequiredText(), {
        text: OPEN_SITE_BUTTON_TEXT,
        url: this.appPublicUrl,
      })
      return
    }
    await this.bind(context, user.id)
  }

  private async handleStartToken(context: TelegramCommandContext): Promise<boolean> {
    const payload = context.payload
    if (!payload?.startsWith(START_PAYLOAD_PREFIX)) return false

    const userId = await this.consumeLinkToken(payload.slice(START_PAYLOAD_PREFIX.length))
    const user = userId ? await this.users.getUserById(userId) : null
    if (!user) {
      await this.telegram.sendMessage(
        context.chatId,
        'Ссылка устарела — сгенерируй новую в настройках аккаунта.',
      )
      return true
    }

    await this.bind(context, user.id)
    return true
  }

  private async bind(context: TelegramCommandContext, userId: string): Promise<void> {
    const subscription = await this.notifications.upsert({
      userId,
      chatId: context.chatId,
      telegramUsername: context.username,
    })
    const slots = resolveUserSlots(
      subscription?.morningTime ?? null,
      subscription?.eveningTime ?? null,
      this.defaultSlots,
    )
    await this.telegram.sendMessage(
      context.chatId,
      buildConnectedText(formatSlotTime(slots.morning), formatSlotTime(slots.evening)),
    )
  }

  private async handleUnsubscribe(chatId: string): Promise<void> {
    const existing = await this.notifications.findByChatId(chatId)
    if (!existing) {
      await this.telegram.sendMessage(chatId, 'Уведомления и так выключены.')
      return
    }
    await this.notifications.deleteByChatId(chatId)
    await this.telegram.sendMessage(
      chatId,
      'Уведомления отключены. Включить снова — в настройках аккаунта.',
    )
  }

  private async consumeLinkToken(token: string): Promise<string | null> {
    try {
      const value = await this.redis.send('GETDEL', [`${LINK_KEY_PREFIX}:${token}`])
      return typeof value === 'string' && value.length > 0 ? value : null
    } catch (error) {
      this.logger.warn(`Redis недоступен при проверке токена: ${String(error)}`)
      return null
    }
  }
}

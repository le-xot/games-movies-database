import {
  type WordleNotificationSubscriptionRecord,
  type WordleNotificationSubscriptionWithChat,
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
import { BadRequestError, NotFoundError } from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'
import { redisSend } from '@backend/utils/redis'
import type { TelegramNotificationChatRecord } from '@backend/modules/telegram/repositories/drizzle-telegram-chat.repository'
import type { TelegramBotService } from '@backend/modules/telegram/telegram-bot.service'
import type { TelegramCommandContext } from '@backend/modules/telegram/telegram-bot.types'
import type { TelegramLinkService } from '@backend/modules/telegram/telegram-link.service'
import type {
  WordleNotificationStatus,
  WordleNotificationUpdate,
} from '@backend/modules/wordle/entities/wordle-notification.entity'
import type { DrizzleWordleNotificationRepository } from '@backend/modules/wordle/repositories/drizzle-wordle-notification.repository'
import type { WordleGameStatus } from '@gmdb/contract'
import type { RedisClient } from 'bun'

const DAY_MS = 24 * 60 * 60 * 1000
export const DEDUP_TTL_SECONDS = 259_200
export const DEDUP_KEY_PREFIX = 'wordle:notify'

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
  subscription: WordleNotificationSubscriptionWithChat
  slot: SlotName
}

export class WordleNotificationService {
  private readonly logger = new Logger(WordleNotificationService.name)
  private readonly appPublicUrl: string
  private readonly defaultSlots: Slots

  constructor(
    private readonly telegram: TelegramBotService,
    private readonly telegramLink: TelegramLinkService,
    private readonly notifications: DrizzleWordleNotificationRepository,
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
      (context) => this.handleUnsubscribe(context),
    )
    telegramLink.onConnected(async (userId) => {
      await this.notifications.upsert(userId)
    })
  }

  /** Ежеминутный тик от общего `Scheduler`. */
  async runTick(now: Date = new Date()): Promise<void> {
    await this.runAtMinute(moscowMinutesOfDay(now), now)
  }

  async runAtMinute(targetMinutes: number, now: Date = new Date()): Promise<void> {
    const subscriptions = await this.notifications.findAllWithChats()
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
    await this.dispatchTargets(targets, now, `minute ${label}`)
  }

  async runCatchUp(now: Date = new Date()): Promise<void> {
    const subscriptions = await this.notifications.findAllWithChats()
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
      this.logger.debug(`Wordle run "${label}" (${today}): no recipients`)
      return
    }

    const results = await Promise.allSettled(
      recipients.map((recipient) => this.sendTo(recipient, today)),
    )
    const sent = results.filter((result) => result.status === 'fulfilled' && result.value).length
    const failed = results.filter((result) => result.status === 'rejected').length
    this.logger.log(
      `🟩 Wordle run "${label}" (${today}): recipients=${recipients.length}, sent=${sent}, failed=${failed}`,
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

  private async claimSend(key: string): Promise<boolean> {
    try {
      const result = await redisSend(this.redis, 'SET', [
        key,
        '1',
        'EX',
        String(DEDUP_TTL_SECONDS),
        'NX',
      ])
      return result === 'OK'
    } catch (error) {
      this.logger.warn(`Redis unavailable, skipping send to prevent duplicates: ${String(error)}`)
      return false
    }
  }

  private async releaseClaim(key: string): Promise<void> {
    try {
      await redisSend(this.redis, 'DEL', [key])
    } catch (error) {
      this.logger.warn(`Redis unavailable, clearing sent marker skipped: ${String(error)}`)
    }
  }

  async getStatus(userId: string): Promise<WordleNotificationStatus> {
    const [chat, subscription] = await Promise.all([
      this.telegramLink.getChatByUserId(userId),
      this.notifications.findByUserId(userId),
    ])
    return this.toStatus(chat, subscription)
  }

  async updateSettings(
    userId: string,
    input: WordleNotificationUpdate,
  ): Promise<WordleNotificationStatus> {
    const chat = await this.telegramLink.getChatByUserId(userId)
    if (!chat) throw new NotFoundError('Telegram не подключён')

    const existing = await this.notifications.findByUserId(userId)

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
        existing?.morningTime ?? null,
        existing?.eveningTime ?? null,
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

    return this.toStatus(chat, updated)
  }

  private toStatus(
    chat: TelegramNotificationChatRecord | null,
    subscription: WordleNotificationSubscriptionRecord | null,
  ): WordleNotificationStatus {
    const slots = subscription
      ? resolveUserSlots(subscription.morningTime, subscription.eveningTime, this.defaultSlots)
      : this.defaultSlots
    return {
      available: this.telegramLink.isAvailable(),
      connected: Boolean(chat),
      telegramUsername: chat?.telegramUsername ?? null,
      morningEnabled: subscription?.morningEnabled ?? false,
      eveningEnabled: subscription?.eveningEnabled ?? false,
      morningTime: formatSlotTime(slots.morning),
      eveningTime: formatSlotTime(slots.evening),
    }
  }

  private async handleSubscribe(context: TelegramCommandContext): Promise<void> {
    const chat = await this.telegramLink.resolveOrBindUser(context)
    if (!chat) {
      await this.telegram.sendMessage(context.chatId, buildConnectRequiredText(), {
        text: OPEN_SITE_BUTTON_TEXT,
        url: this.appPublicUrl,
      })
      return
    }

    const subscription = await this.notifications.updateSettings(chat.userId, {
      morningEnabled: true,
      eveningEnabled: true,
    })
    const slots = resolveUserSlots(
      subscription.morningTime,
      subscription.eveningTime,
      this.defaultSlots,
    )
    await this.telegram.sendMessage(
      context.chatId,
      buildConnectedText(formatSlotTime(slots.morning), formatSlotTime(slots.evening)),
    )
  }

  private async handleUnsubscribe(context: TelegramCommandContext): Promise<void> {
    const [chat, userId] = await Promise.all([
      this.telegramLink.getChatByChatId(context.chatId),
      this.telegramLink.resolveUserId(context),
    ])
    const existing = userId ? await this.notifications.findByUserId(userId) : null
    const wasActive = Boolean(existing && (existing.morningEnabled || existing.eveningEnabled))
    if (userId && wasActive) {
      await this.notifications.updateSettings(userId, {
        morningEnabled: false,
        eveningEnabled: false,
      })
    }
    if (!chat || !wasActive) {
      await this.telegram.sendMessage(context.chatId, 'Напоминания про Вордли и так выключены.')
      return
    }
    await this.telegram.sendMessage(
      context.chatId,
      'Напоминания про Вордли отключены. Включить снова — командой /wordle_notification или в настройках аккаунта.',
    )
  }
}

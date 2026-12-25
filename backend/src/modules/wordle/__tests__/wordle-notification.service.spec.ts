import { describe, expect, it, mock } from 'bun:test'
import { WordleGameStatus } from '@gmdb/contract'
import { createMock } from '@backend/__tests__/helpers/mock-factory'
import { TelegramBotService } from '@backend/modules/telegram/telegram-bot.service'
import { TelegramLinkService } from '@backend/modules/telegram/telegram-link.service'
import { DrizzleWordleNotificationRepository } from '@backend/modules/wordle/repositories/drizzle-wordle-notification.repository'
import {
  WordleNotificationService,
  type WordleNotificationConfig,
} from '@backend/modules/wordle/wordle-notification.service'
import type { RedisClient } from 'bun'

const NOW = new Date('2026-09-20T10:00:00.000Z') // 13:00 MSK
const YESTERDAY = '2026-09-19'

const CONFIG: WordleNotificationConfig = {
  appPublicUrl: 'https://example.test',
  morningRaw: '12:00',
  eveningRaw: '20:00',
}

type SentCall = [string, string, { text: string; url: string }?]

function sentCalls(telegram: TelegramBotService): SentCall[] {
  return (telegram.sendMessage as unknown as ReturnType<typeof mock>).mock.calls as SentCall[]
}

function makeSubscription(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 1,
    userId: 'user-1',
    chatId: '42',
    telegramUsername: 'ivan',
    morningEnabled: true,
    eveningEnabled: true,
    morningTime: null,
    eveningTime: null,
    createdAt: '2026-09-01T00:00:00Z',
    ...overrides,
  }
}

function makeGame(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'game-1',
    userId: 'user-1',
    date: YESTERDAY,
    answer: 'слово',
    guesses: ['слово'],
    status: WordleGameStatus.WON,
    createdAt: '2026-09-19T10:00:00Z',
    ...overrides,
  }
}

function makeChat(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 1,
    userId: 'user-1',
    chatId: '42',
    telegramUsername: 'ivan',
    createdAt: '2026-09-01T00:00:00Z',
    ...overrides,
  }
}

function createService() {
  const telegram = createMock(TelegramBotService)
  const telegramLink = createMock(TelegramLinkService)
  telegramLink.isAvailable = mock(() => true)
  telegramLink.getChatByUserId = mock(() => Promise.resolve(makeChat() as never))
  telegramLink.getChatByChatId = mock(() => Promise.resolve(makeChat() as never))
  telegramLink.resolveOrBindUser = mock(() => Promise.resolve(makeChat() as never))
  const notifications = createMock(DrizzleWordleNotificationRepository)
  notifications.findAllWithChats = mock(() => Promise.resolve([]))
  notifications.updateSettings = mock(() => Promise.resolve(makeSubscription() as never))
  const redis: { send: (command: string, args: string[]) => Promise<unknown> } = {
    send: () => Promise.resolve('OK'),
  }
  const service = new WordleNotificationService(
    telegram,
    telegramLink,
    notifications,
    redis as unknown as RedisClient,
    CONFIG,
  )
  return { service, telegram, telegramLink, notifications, redis }
}

function stubAudience(
  notifications: DrizzleWordleNotificationRepository,
  telegram: TelegramBotService,
  options: {
    subscriptions?: unknown[]
    winners?: string[]
    finished?: string[]
    games?: unknown[]
    send?: (chatId: string, text: string) => Promise<boolean>
  } = {},
) {
  notifications.findAllWithChats = mock(() =>
    Promise.resolve((options.subscriptions ?? [makeSubscription()]) as never),
  )
  notifications.findUserIdsWonOnDate = mock(() => Promise.resolve(options.winners ?? ['user-1']))
  notifications.findUserIdsFinishedOnDate = mock(() => Promise.resolve(options.finished ?? []))
  notifications.findFinishedGamesByUserIds = mock(() =>
    Promise.resolve((options.games ?? [makeGame()]) as never),
  )
  telegram.sendMessage = mock(options.send ?? (() => Promise.resolve(true)))
}

const BOT_INFO = {
  id: 1,
  is_bot: true,
  first_name: 'Wordle',
  username: 'wordle_bot',
} as never

function textUpdate(text: string) {
  return {
    update_id: 1,
    message: {
      message_id: 10,
      date: 1_760_000_000,
      text,
      chat: { id: 42, type: 'private' },
      from: { id: 7, is_bot: false, first_name: 'Иван' },
    },
  }
}

function createRoutedService() {
  const telegram = new TelegramBotService({
    token: '123:abc',
    webhookUrl: 'https://example.test/api/telegram/webhook',
    webhookSecret: 'secret_123',
    botInfo: BOT_INFO,
    fetch: (() => Promise.reject(new Error('сеть в тестах запрещена'))) as unknown as typeof fetch,
  })
  const sent: SentCall[] = []
  telegram.sendMessage = mock(
    async (chatId: string, text: string, button?: { text: string; url: string }) => {
      sent.push(button ? [chatId, text, button] : [chatId, text])
      return true
    },
  )

  const notifications = createMock(DrizzleWordleNotificationRepository)
  notifications.findAllWithChats = mock(() => Promise.resolve([]))
  notifications.updateSettings = mock(() => Promise.resolve(makeSubscription() as never))
  const telegramLink = createMock(TelegramLinkService)
  telegramLink.isAvailable = mock(() => true)
  const redis = { send: mock(() => Promise.resolve('OK')) }
  const service = new WordleNotificationService(
    telegram,
    telegramLink,
    notifications,
    redis as unknown as RedisClient,
    CONFIG,
  )

  return { service, telegram, telegramLink, notifications, redis, sent }
}

describe('WordleNotificationService через настоящий роутинг бота', () => {
  it('обрабатывает /wordle_notification и включает напоминания для привязанного чата', async () => {
    const { telegram, telegramLink, notifications } = createRoutedService()
    telegramLink.resolveOrBindUser = mock(() =>
      Promise.resolve(makeChat({ userId: 'user-9' }) as never),
    )

    await telegram.handleUpdate(textUpdate('/wordle_notification'))

    expect(telegramLink.resolveOrBindUser).toHaveBeenCalledTimes(1)
    expect(notifications.updateSettings).toHaveBeenCalledWith('user-9', {
      morningEnabled: true,
      eveningEnabled: true,
    })
  })

  it('выключает напоминания по /wordle_notification_off, не отвязывая общий чат', async () => {
    const { telegram, telegramLink, notifications } = createRoutedService()
    telegramLink.getChatByChatId = mock(() => Promise.resolve(makeChat() as never))
    telegramLink.resolveUserId = mock(() => Promise.resolve('user-1'))
    notifications.findByUserId = mock(() => Promise.resolve(makeSubscription() as never))

    await telegram.handleUpdate(textUpdate('/wordle_notification_off'))

    expect(telegramLink.resolveOrBindUser).not.toHaveBeenCalled()
    expect(notifications.updateSettings).toHaveBeenCalledWith('user-1', {
      morningEnabled: false,
      eveningEnabled: false,
    })
  })
})

describe('WordleNotificationService.runAtMinute', () => {
  it('sends the morning text with the streak to winners without a finished game', async () => {
    const { service, notifications, telegram, redis } = createService()
    redis.send = mock((command: string) => Promise.resolve(command === 'EXISTS' ? 0 : 'OK'))
    stubAudience(notifications, telegram, {
      subscriptions: [
        makeSubscription(),
        makeSubscription({ id: 2, userId: 'user-2', chatId: '43' }),
      ],
      winners: ['user-1', 'user-2'],
      finished: ['user-2'],
      games: [makeGame()],
    })

    await service.runAtMinute(12 * 60, NOW)

    expect(telegram.sendMessage).toHaveBeenCalledTimes(1)
    const [chatId, text] = sentCalls(telegram)[0] as SentCall
    expect(chatId).toBe('42')
    expect(text).toContain('Уже 1 день подряд в серии')
  })

  it('dispatches custom per-user morning and evening slots scheduled for the same minute', async () => {
    const { service, notifications, telegram } = createService()
    stubAudience(notifications, telegram, {
      subscriptions: [
        makeSubscription({
          id: 1,
          userId: 'user-1',
          chatId: '42',
          morningTime: '15:30',
          eveningTime: '22:00',
        }),
        makeSubscription({
          id: 2,
          userId: 'user-2',
          chatId: '43',
          morningTime: '09:00',
          eveningTime: '15:30',
        }),
        makeSubscription({
          id: 3,
          userId: 'user-3',
          chatId: '44',
          morningTime: '12:00',
          eveningTime: '20:00',
        }),
      ],
      winners: ['user-1', 'user-2', 'user-3'],
      games: [
        makeGame({ id: 'g1', userId: 'user-1' }),
        makeGame({ id: 'g2', userId: 'user-2' }),
        makeGame({ id: 'g3', userId: 'user-3' }),
      ],
    })

    await service.runAtMinute(15 * 60 + 30, NOW)

    expect(telegram.sendMessage).toHaveBeenCalledTimes(2)
    const calls = sentCalls(telegram)
    expect(calls[0]?.[0]).toBe('42')
    expect(calls[0]?.[1]).toContain('Новый день — новое слово')
    expect(calls[1]?.[0]).toBe('43')
    expect(calls[1]?.[1]).toContain('под угрозой')
  })

  it('skips a disabled slot', async () => {
    const { service, notifications, telegram } = createService()
    stubAudience(notifications, telegram, {
      subscriptions: [makeSubscription({ morningEnabled: false })],
    })

    await service.runAtMinute(12 * 60, NOW)

    expect(telegram.sendMessage).not.toHaveBeenCalled()
  })

  it('does not send twice for the same slot and date', async () => {
    const { service, notifications, telegram, redis } = createService()
    redis.send = mock((command: string) => Promise.resolve(command === 'SET' ? null : 'OK'))
    stubAudience(notifications, telegram)

    await service.runAtMinute(12 * 60, NOW)

    expect(telegram.sendMessage).not.toHaveBeenCalled()
  })

  it('atomically claims the dedup key with SET NX before sending', async () => {
    const { service, notifications, telegram, redis } = createService()
    const calls: Array<{ command: string; args: string[] }> = []
    redis.send = mock((command: string, args: string[]) => {
      calls.push({ command, args })
      return Promise.resolve('OK')
    })
    stubAudience(notifications, telegram)

    await service.runAtMinute(12 * 60, NOW)

    expect(calls).toEqual([
      {
        command: 'SET',
        args: ['wordle:notify:morning:2026-09-20:user-1', '1', 'EX', '259200', 'NX'],
      },
    ])
  })

  it('releases the dedup claim when the send fails', async () => {
    const { service, notifications, telegram, redis } = createService()
    const calls: Array<{ command: string; args: string[] }> = []
    redis.send = mock((command: string, args: string[]) => {
      calls.push({ command, args })
      return Promise.resolve('OK')
    })
    stubAudience(notifications, telegram, { send: () => Promise.resolve(false) })

    await service.runAtMinute(12 * 60, NOW)

    expect(calls).toEqual([
      {
        command: 'SET',
        args: ['wordle:notify:morning:2026-09-20:user-1', '1', 'EX', '259200', 'NX'],
      },
      {
        command: 'DEL',
        args: ['wordle:notify:morning:2026-09-20:user-1'],
      },
    ])
  })

  it('sends only once when two replicas race on the same slot', async () => {
    const {
      service: replicaA,
      notifications: notifA,
      telegram: tgA,
      redis: redisA,
    } = createService()
    const {
      service: replicaB,
      notifications: notifB,
      telegram: tgB,
      redis: redisB,
    } = createService()
    const claimedKeys = new Set<string>()
    const sharedRedisSend = mock((command: string, args: string[]) => {
      const key = args[0] ?? ''
      if (command === 'SET') {
        if (claimedKeys.has(key)) return Promise.resolve(null)
        claimedKeys.add(key)
        return Promise.resolve('OK')
      }
      if (command === 'DEL') claimedKeys.delete(key)
      return Promise.resolve(1)
    })
    redisA.send = sharedRedisSend
    redisB.send = sharedRedisSend
    stubAudience(notifA, tgA)
    stubAudience(notifB, tgB)

    await Promise.all([replicaA.runAtMinute(12 * 60, NOW), replicaB.runAtMinute(12 * 60, NOW)])

    expect(sentCalls(tgA).length + sentCalls(tgB).length).toBe(1)
  })

  it('keeps sending to other recipients when one fails', async () => {
    const { service, notifications, telegram } = createService()
    stubAudience(notifications, telegram, {
      subscriptions: [
        makeSubscription(),
        makeSubscription({ id: 2, userId: 'user-2', chatId: '43' }),
      ],
      winners: ['user-1', 'user-2'],
      games: [makeGame(), makeGame({ id: 'game-2', userId: 'user-2' })],
      send: (chatId) => {
        if (chatId === '42') return Promise.reject(new Error('boom'))
        return Promise.resolve(true)
      },
    })

    await service.runAtMinute(12 * 60, NOW)

    expect(telegram.sendMessage).toHaveBeenCalledTimes(2)
  })
})

describe('WordleNotificationService.runCatchUp', () => {
  it('picks morning, evening, or nothing per user according to their custom schedule', async () => {
    const { service, notifications, telegram } = createService()
    stubAudience(notifications, telegram, {
      subscriptions: [
        // 13:00 MSK: between 12:00 and 20:00 -> morning
        makeSubscription({ id: 1, userId: 'user-1', chatId: '42' }),
        // 13:00 MSK: after custom evening 12:30 -> evening
        makeSubscription({
          id: 2,
          userId: 'user-2',
          chatId: '43',
          morningTime: '09:00',
          eveningTime: '12:30',
        }),
        // 13:00 MSK: before custom morning 15:00 -> skip
        makeSubscription({
          id: 3,
          userId: 'user-3',
          chatId: '44',
          morningTime: '15:00',
          eveningTime: '22:00',
        }),
      ],
      winners: ['user-1', 'user-2', 'user-3'],
      games: [
        makeGame({ id: 'g1', userId: 'user-1' }),
        makeGame({ id: 'g2', userId: 'user-2' }),
        makeGame({ id: 'g3', userId: 'user-3' }),
      ],
    })

    await service.runCatchUp(NOW) // 13:00 MSK

    expect(telegram.sendMessage).toHaveBeenCalledTimes(2)
    const calls = sentCalls(telegram)
    expect(calls[0]?.[0]).toBe('42')
    expect(calls[0]?.[1]).toContain('Новый день — новое слово')
    expect(calls[1]?.[0]).toBe('43')
    expect(calls[1]?.[1]).toContain('под угрозой')
  })

  it('does not catch up after 23:30 MSK for default slots', async () => {
    const { service, notifications, telegram } = createService()
    stubAudience(notifications, telegram)

    await service.runCatchUp(new Date('2026-09-20T20:45:00.000Z')) // 23:45 MSK

    expect(telegram.sendMessage).not.toHaveBeenCalled()
  })
})

describe('WordleNotificationService.runTick', () => {
  it('dispatches subscriptions matching the Moscow minute of the tick', async () => {
    const { service, notifications, telegram } = createService()
    stubAudience(notifications, telegram, {
      subscriptions: [
        makeSubscription({ morningTime: '14:15', eveningTime: '21:00' }),
        makeSubscription({ id: 2, userId: 'user-2', chatId: '43' }),
      ],
      winners: ['user-1', 'user-2'],
      games: [makeGame(), makeGame({ id: 'g2', userId: 'user-2' })],
    })

    await service.runTick(new Date('2026-09-20T11:15:00.000Z')) // 14:15 MSK

    expect(telegram.sendMessage).toHaveBeenCalledTimes(1)
    expect(sentCalls(telegram)[0]?.[0]).toBe('42')
  })
})

describe('WordleNotificationService commands & settings', () => {
  it('registers the wordle commands in the bot', () => {
    const { telegram, telegramLink } = createService()

    expect(telegram.registerCommand).toHaveBeenCalledTimes(2)
    expect(telegram.registerCommand).toHaveBeenNthCalledWith(
      1,
      'wordle_notification',
      'Включить напоминания про Вордли',
      expect.any(Function),
    )
    expect(telegram.registerCommand).toHaveBeenNthCalledWith(
      2,
      'wordle_notification_off',
      'Выключить напоминания про Вордли',
      expect.any(Function),
    )
    expect(telegramLink.onConnected).toHaveBeenCalledTimes(1)
  })

  it('auto-matches a telegram user via TelegramLinkService and enables slots', async () => {
    const { service, telegram, telegramLink, notifications } = createService()
    telegramLink.resolveOrBindUser = mock(() =>
      Promise.resolve(makeChat({ userId: 'user-9' }) as never),
    )
    notifications.updateSettings = mock(() =>
      Promise.resolve(
        makeSubscription({ userId: 'user-9', morningTime: '09:30', eveningTime: '21:45' }) as never,
      ),
    )
    telegram.sendMessage = mock(() => Promise.resolve(true))

    await service['handleSubscribe']({
      command: 'wordle_notification',
      payload: null,
      chatId: '42',
      fromId: '7',
      username: null,
    })

    expect(notifications.updateSettings).toHaveBeenCalledWith('user-9', {
      morningEnabled: true,
      eveningEnabled: true,
    })
    const text = sentCalls(telegram)[0]?.[1]
    expect(text).toContain('09:30 и 21:45')
  })

  it('explains how to connect when there is no account match', async () => {
    const { service, telegram, telegramLink } = createService()
    telegramLink.resolveOrBindUser = mock(() => Promise.resolve(null))

    await service['handleSubscribe']({
      command: 'wordle_notification',
      payload: null,
      chatId: '42',
      fromId: '7',
      username: null,
    })

    const [chatId, text, button] = sentCalls(telegram)[0] as SentCall
    expect(chatId).toBe('42')
    expect(text).toContain('зайди на сайт через Telegram')
    expect(button).toEqual({ text: 'Открыть сайт', url: 'https://example.test' })
  })

  it('fails closed when Redis errors while claiming send lock', async () => {
    const { service, redis } = createService()
    redis.send = mock(() => Promise.reject(new Error('redis down')))

    expect(await service['claimSend']('wordle:notify:morning:2026-01-01:user-1')).toBe(false)
  })

  it('disables slots on wordle_notification_off without re-binding a disconnected chat', async () => {
    const { service, telegram, telegramLink, notifications } = createService()
    telegramLink.getChatByChatId = mock(() => Promise.resolve(makeChat() as never))
    telegramLink.resolveUserId = mock(() => Promise.resolve('user-1'))
    notifications.findByUserId = mock(() => Promise.resolve(makeSubscription() as never))
    const context = {
      command: 'wordle_notification_off',
      payload: null,
      chatId: '42',
      fromId: '7',
      username: null,
    }

    await service['handleUnsubscribe'](context)

    expect(telegramLink.resolveOrBindUser).not.toHaveBeenCalled()
    expect(notifications.updateSettings).toHaveBeenCalledWith('user-1', {
      morningEnabled: false,
      eveningEnabled: false,
    })

    telegramLink.getChatByChatId = mock(() => Promise.resolve(null))
    notifications.findByUserId = mock(() => Promise.resolve(makeSubscription() as never))
    notifications.updateSettings = mock(() => Promise.resolve(makeSubscription() as never))
    await service['handleUnsubscribe'](context)
    expect(telegramLink.resolveOrBindUser).not.toHaveBeenCalled()
    expect(notifications.updateSettings).toHaveBeenCalledWith('user-1', {
      morningEnabled: false,
      eveningEnabled: false,
    })
    const texts = sentCalls(telegram).map((call) => call[1])
    expect(texts.some((text) => text.includes('и так выключены'))).toBe(true)
  })

  it('returns status defaults and stored custom times', async () => {
    const { service, notifications, telegramLink } = createService()
    telegramLink.isAvailable = mock(() => true)
    telegramLink.getChatByUserId = mock(() => Promise.resolve(null))
    notifications.findByUserId = mock(() => Promise.resolve(null))

    const empty = await service.getStatus('user-1')
    expect(empty).toEqual({
      available: true,
      connected: false,
      telegramUsername: null,
      morningEnabled: false,
      eveningEnabled: false,
      morningTime: '12:00',
      eveningTime: '20:00',
    })

    telegramLink.getChatByUserId = mock(() => Promise.resolve(makeChat() as never))
    notifications.findByUserId = mock(() =>
      Promise.resolve(
        makeSubscription({
          morningEnabled: false,
          eveningEnabled: true,
          morningTime: '09:15',
          eveningTime: '22:30',
        }) as never,
      ),
    )
    const connected = await service.getStatus('user-1')
    expect(connected.connected).toBe(true)
    expect(connected.morningEnabled).toBe(false)
    expect(connected.morningTime).toBe('09:15')
    expect(connected.eveningTime).toBe('22:30')
  })

  it('updates custom notification times and returns the new status', async () => {
    const { service, notifications } = createService()
    notifications.findByUserId = mock(() => Promise.resolve(makeSubscription() as never))
    notifications.updateSettings = mock(() =>
      Promise.resolve(makeSubscription({ morningTime: '09:30', eveningTime: '21:15' }) as never),
    )

    const status = await service.updateSettings('user-1', {
      morningTime: '09:30',
      eveningTime: '21:15',
    })

    expect(notifications.updateSettings).toHaveBeenCalledWith('user-1', {
      morningEnabled: undefined,
      eveningEnabled: undefined,
      morningTime: '09:30',
      eveningTime: '21:15',
    })
    expect(status.morningTime).toBe('09:30')
    expect(status.eveningTime).toBe('21:15')
  })

  it('rejects invalid time format and inverted slot order', async () => {
    const { service, notifications } = createService()
    notifications.findByUserId = mock(() => Promise.resolve(makeSubscription() as never))

    await expect(service.updateSettings('user-1', { morningTime: '25:00' })).rejects.toThrow(
      'Некорректный формат времени (ЧЧ:ММ)',
    )
    await expect(service.updateSettings('user-1', { eveningTime: '9:00' })).rejects.toThrow(
      'Некорректный формат времени (ЧЧ:ММ)',
    )
    await expect(service.updateSettings('user-1', { morningTime: '20:00' })).rejects.toThrow(
      'Утреннее напоминание должно быть раньше вечернего',
    )
    await expect(
      service.updateSettings('user-1', { morningTime: '21:00', eveningTime: '20:30' }),
    ).rejects.toThrow('Утреннее напоминание должно быть раньше вечернего')
  })

  it('throws when updating settings without a connected telegram chat', async () => {
    const { service, telegramLink } = createService()
    telegramLink.getChatByUserId = mock(() => Promise.resolve(null))

    await expect(service.updateSettings('user-1', { morningEnabled: false })).rejects.toThrow(
      'Telegram не подключён',
    )
  })
})

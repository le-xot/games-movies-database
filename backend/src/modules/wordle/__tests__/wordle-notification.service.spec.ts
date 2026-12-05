import { describe, expect, it, mock } from 'bun:test'
import { createMock } from '@backend/__tests__/helpers/mock-factory'
import { WordleGameStatus } from '@backend/enums'
import { TelegramBotService } from '@backend/modules/telegram/telegram-bot.service'
import { UserService } from '@backend/modules/user/user.service'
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

function createService() {
  const telegram = createMock(TelegramBotService)
  const notifications = createMock(DrizzleWordleNotificationRepository)
  notifications.findAll = mock(() => Promise.resolve([]))
  const users = createMock(UserService)
  const redis: { send: (command: string, args: string[]) => Promise<unknown> } = {
    send: () => Promise.resolve('OK'),
  }
  const service = new WordleNotificationService(
    telegram,
    notifications,
    users,
    redis as unknown as RedisClient,
    CONFIG,
  )
  return { service, telegram, notifications, users, redis }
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
  notifications.findAll = mock(() =>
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
  ) as unknown as TelegramBotService['sendMessage']

  const notifications = createMock(DrizzleWordleNotificationRepository)
  notifications.findAll = mock(() => Promise.resolve([]))
  const users = createMock(UserService)
  const redis = { send: mock(() => Promise.resolve('OK')) }
  const service = new WordleNotificationService(
    telegram,
    notifications,
    users,
    redis as unknown as RedisClient,
    CONFIG,
  )

  return { service, telegram, notifications, users, redis, sent }
}

describe('WordleNotificationService через настоящий роутинг бота', () => {
  it('обрабатывает /wordle_notification и привязывает чат по telegram id', async () => {
    const { telegram, notifications, users } = createRoutedService()
    users.getUserByPlatformId = mock(() => Promise.resolve({ id: 'user-9' } as never))

    await telegram.handleUpdate(textUpdate('/wordle_notification'))

    expect(users.getUserByPlatformId).toHaveBeenCalledWith('TELEGRAM', '7')
    expect(notifications.upsert).toHaveBeenCalledWith({
      userId: 'user-9',
      chatId: '42',
      telegramUsername: null,
    })
  })

  it('отписывает чат по /wordle_notification_off', async () => {
    const { telegram, notifications } = createRoutedService()
    notifications.findByChatId = mock(() =>
      Promise.resolve({ userId: 'user-1', chatId: '42' } as never),
    )

    await telegram.handleUpdate(textUpdate('/wordle_notification_off'))

    expect(notifications.deleteByChatId).toHaveBeenCalledWith('42')
  })

  it('проводит /start wordle_<token> до привязки', async () => {
    const { telegram, notifications, users, redis } = createRoutedService()
    redis.send = mock(() => Promise.resolve('user-1'))
    users.getUserById = mock(() => Promise.resolve({ id: 'user-1' } as never))

    await telegram.handleUpdate(textUpdate('/start wordle_token-1'))

    expect(notifications.upsert).toHaveBeenCalledWith({
      userId: 'user-1',
      chatId: '42',
      telegramUsername: null,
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
    const { telegram } = createService()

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
    expect(telegram.registerStartHandler).toHaveBeenCalledTimes(1)
  })

  it('binds a chat with a valid start token and reports custom times if kept', async () => {
    const { service, telegram, notifications, users, redis } = createService()
    redis.send = mock(() => Promise.resolve('user-1'))
    users.getUserById = mock(() => Promise.resolve({ id: 'user-1' } as never))
    notifications.upsert = mock(() =>
      Promise.resolve(makeSubscription({ morningTime: '09:30', eveningTime: '21:45' }) as never),
    )
    telegram.sendMessage = mock(() => Promise.resolve(true))

    await expect(
      service['handleStartToken']({
        command: 'start',
        payload: 'wordle_token-1',
        chatId: '42',
        fromId: '7',
        username: 'ivan',
      }),
    ).resolves.toBe(true)

    expect(notifications.upsert).toHaveBeenCalledWith({
      userId: 'user-1',
      chatId: '42',
      telegramUsername: 'ivan',
    })
    const text = sentCalls(telegram)[0]?.[1]
    expect(text).toContain('09:30 и 21:45')
  })

  it('ignores a start payload that belongs to another feature', async () => {
    const { service, redis, users } = createService()
    redis.send = mock(() => Promise.resolve('user-1'))

    await expect(
      service['handleStartToken']({
        command: 'start',
        payload: 'something-else',
        chatId: '42',
        fromId: '7',
        username: null,
      }),
    ).resolves.toBe(false)

    expect(redis.send).not.toHaveBeenCalled()
    expect(users.getUserById).not.toHaveBeenCalled()
  })

  it('reports an expired link token', async () => {
    const { service, telegram, notifications, redis } = createService()
    redis.send = mock(() => Promise.resolve(null))

    await expect(
      service['handleStartToken']({
        command: 'start',
        payload: 'wordle_stale',
        chatId: '42',
        fromId: '7',
        username: null,
      }),
    ).resolves.toBe(true)

    expect(notifications.upsert).not.toHaveBeenCalled()
    const text = sentCalls(telegram)[0]?.[1]
    expect(text).toContain('устарела')
  })

  it('auto-matches a telegram login by platform id', async () => {
    const { service, telegram, notifications, users } = createService()
    users.getUserByPlatformId = mock(() => Promise.resolve({ id: 'user-9' } as never))
    telegram.sendMessage = mock(() => Promise.resolve(true))

    await service['handleSubscribe']({
      command: 'wordle_notification',
      payload: null,
      chatId: '42',
      fromId: '7',
      username: null,
    })

    expect(users.getUserByPlatformId).toHaveBeenCalledWith('TELEGRAM', '7')
    expect(notifications.upsert).toHaveBeenCalledWith({
      userId: 'user-9',
      chatId: '42',
      telegramUsername: null,
    })
  })

  it('explains how to connect when there is no account match', async () => {
    const { service, telegram, users } = createService()
    users.getUserByPlatformId = mock(() => Promise.resolve(null))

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

  it('unbinds on wordle_notification_off and reports when there was nothing to unbind', async () => {
    const { service, telegram, notifications } = createService()
    notifications.findByChatId = mock(() =>
      Promise.resolve({ userId: 'user-1', chatId: '42' } as never),
    )

    await service['handleUnsubscribe']('42')

    expect(notifications.deleteByChatId).toHaveBeenCalledWith('42')

    notifications.findByChatId = mock(() => Promise.resolve(null))
    await service['handleUnsubscribe']('42')
    const texts = sentCalls(telegram).map((call) => call[1])
    expect(texts.some((text) => text.includes('и так выключены'))).toBe(true)
  })

  it('creates a one-time deep link', async () => {
    const { service, telegram, redis } = createService()
    telegram.isConfigured = mock(() => true)
    telegram.getBotUsername = mock(() => Promise.resolve('wordle_bot'))
    const sets: string[][] = []
    redis.send = mock((command: string, args: string[]) => {
      if (command === 'SET') sets.push(args)
      return Promise.resolve('OK')
    })

    const result = await service.createLink('user-1')

    expect(result.url).toMatch(/^https:\/\/t\.me\/wordle_bot\?start=wordle_/)
    expect(sets[0]?.[0]).toMatch(/^wordle:notify:link:/)
    expect(sets[0]?.[1]).toBe('user-1')
    expect(sets[0]?.[2]).toBe('EX')
    expect(sets[0]?.[3]).toBe('600')
  })

  it('rejects link creation when the bot is not configured', async () => {
    const { service, telegram } = createService()
    telegram.isConfigured = mock(() => false)

    await expect(service.createLink('user-1')).rejects.toThrow('Уведомления недоступны')
  })

  it('returns status defaults and stored custom times', async () => {
    const { service, notifications, telegram } = createService()
    telegram.isConfigured = mock(() => true)
    notifications.findByUserId = mock(() => Promise.resolve(null))

    const empty = await service.getStatus('user-1')
    expect(empty).toEqual({
      available: true,
      connected: false,
      telegramUsername: null,
      morningEnabled: true,
      eveningEnabled: true,
      morningTime: '12:00',
      eveningTime: '20:00',
    })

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
    const { service, notifications, telegram } = createService()
    telegram.isConfigured = mock(() => true)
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

  it('throws when updating settings without a subscription', async () => {
    const { service, notifications } = createService()
    notifications.findByUserId = mock(() => Promise.resolve(null))

    await expect(service.updateSettings('user-1', { morningEnabled: false })).rejects.toThrow(
      'Подписка не найдена',
    )
  })

  it('deletes the subscription on disconnect', async () => {
    const { service, notifications } = createService()
    await service.disconnect('user-1')
    expect(notifications.deleteByUserId).toHaveBeenCalledWith('user-1')
  })
})

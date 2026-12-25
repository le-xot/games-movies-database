import { describe, expect, it, mock } from 'bun:test'
import { createMock } from '@backend/__tests__/helpers/mock-factory'
import { DrizzleTelegramChatRepository } from '@backend/modules/telegram/repositories/drizzle-telegram-chat.repository'
import { TelegramBotService } from '@backend/modules/telegram/telegram-bot.service'
import { TelegramLinkService } from '@backend/modules/telegram/telegram-link.service'
import { UserService } from '@backend/modules/user/user.service'
import type { RedisClient } from 'bun'

const BOT_INFO = {
  id: 1,
  is_bot: true,
  first_name: 'GMDB',
  username: 'gmdb_bot',
} as never

function startUpdate(payload: string) {
  return {
    update_id: 1,
    message: {
      message_id: 10,
      date: 1_760_000_000,
      text: `/start ${payload}`,
      chat: { id: 42, type: 'private' },
      from: { id: 7, is_bot: false, first_name: 'Иван', username: 'ivan' },
    },
  }
}

function createService() {
  const telegram = new TelegramBotService({
    token: '123:abc',
    webhookUrl: 'https://example.test/api/telegram/webhook',
    webhookSecret: 'secret_123',
    botInfo: BOT_INFO,
    fetch: (() => Promise.reject(new Error('no network'))) as unknown as typeof fetch,
  })
  const sent: [string, string][] = []
  telegram.sendMessage = mock(async (chatId: string, text: string) => {
    sent.push([chatId, text])
    return true
  })

  const chats = createMock(DrizzleTelegramChatRepository)
  chats.upsert = mock((data) =>
    Promise.resolve({ id: 1, createdAt: '2026-12-05T00:00:00Z', ...data }),
  )
  const users = createMock(UserService)
  const redis: { send: (cmd: string, args: string[]) => Promise<unknown> } = {
    send: mock(() => Promise.resolve('OK')),
  }

  const service = new TelegramLinkService(telegram, chats, users, redis as unknown as RedisClient, {
    appPublicUrl: 'https://example.test',
  })

  return { service, telegram, chats, users, redis, sent }
}

describe('TelegramLinkService', () => {
  it('creates a one-time notify_ deep link', async () => {
    const { service, redis } = createService()
    const sets: string[][] = []
    redis.send = mock((cmd: string, args: string[]) => {
      if (cmd === 'SET') sets.push(args)
      return Promise.resolve('OK')
    })

    const link = await service.createLink('user-1')
    expect(link.url).toMatch(/^https:\/\/t\.me\/gmdb_bot\?start=notify_/)
    expect(sets[0]?.[0]).toMatch(/^telegram:notify:link:/)
    expect(sets[0]?.[1]).toBe('user-1')
  })

  it('binds chat on /start notify_<token> and invokes connected listeners', async () => {
    const { service, telegram, chats, users, redis, sent } = createService()
    const connected = mock(() => Promise.resolve())
    service.onConnected(connected)

    redis.send = mock(() => Promise.resolve('user-1'))
    users.getUserById = mock(() => Promise.resolve({ id: 'user-1' } as never))

    await telegram.handleUpdate(startUpdate('notify_tok123'))

    expect(chats.upsert).toHaveBeenCalledWith({
      userId: 'user-1',
      chatId: '42',
      telegramUsername: 'ivan',
    })
    expect(connected).toHaveBeenCalledWith('user-1')
    expect(sent[0]?.[1]).toContain('Telegram подключён')
  })

  it('reports expired /start notify_<token> links and ignores non-notify /start payloads', async () => {
    const { telegram, chats, redis, sent } = createService()
    redis.send = mock(() => Promise.resolve(null))

    await telegram.handleUpdate(startUpdate('wordle_expired'))
    expect(redis.send).not.toHaveBeenCalled()
    expect(chats.upsert).not.toHaveBeenCalled()
    expect(sent).toHaveLength(1)
    expect(sent[0]?.[1]).toBe(telegram.helpText())

    await telegram.handleUpdate(startUpdate('notify_expired'))
    expect(redis.send).toHaveBeenCalledTimes(1)
    expect(chats.upsert).not.toHaveBeenCalled()
    expect(sent).toHaveLength(2)
    expect(sent[1]?.[1]).toContain('устарела')
  })

  it('resolves chat-bound and Telegram OIDC users without mutating chats in resolveUserId', async () => {
    const { service, chats, users } = createService()
    chats.findByChatId = mock(() => Promise.resolve(null))
    users.getUserByPlatformId = mock(() => Promise.resolve({ id: 'user-9' } as never))

    expect(await service.resolveUserId({ chatId: '42', fromId: '777' })).toBe('user-9')
    expect(chats.upsert).not.toHaveBeenCalled()

    chats.findByChatId = mock(() => Promise.resolve({ userId: 'user-1' } as never))
    expect(await service.resolveUserId({ chatId: '42', fromId: '777' })).toBe('user-1')
    expect(chats.upsert).not.toHaveBeenCalled()
  })

  it('auto-binds Telegram OIDC users in resolveOrBindUser', async () => {
    const { service, chats, users } = createService()
    chats.findByChatId = mock(() => Promise.resolve(null))
    users.getUserByPlatformId = mock(() => Promise.resolve({ id: 'user-9' } as never))

    const resolved = await service.resolveOrBindUser({
      chatId: '42',
      fromId: '777',
      username: 'ivan',
    })

    expect(resolved?.userId).toBe('user-9')
    expect(chats.upsert).toHaveBeenCalledWith({
      userId: 'user-9',
      chatId: '42',
      telegramUsername: 'ivan',
    })
  })

  it('deletes chat on disconnect', async () => {
    const { service, chats } = createService()
    await service.disconnect('user-1')
    expect(chats.deleteByUserId).toHaveBeenCalledWith('user-1')
  })
})

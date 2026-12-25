import { expect, it } from 'bun:test'
import crypto from 'node:crypto'
import { WordleGameStatus } from '@gmdb/contract'
import { wordleGames } from '@gmdb/database/schema'
import { DrizzleTelegramChatRepository } from '@backend/modules/telegram/repositories/drizzle-telegram-chat.repository'
import { DrizzleWeatherNotificationRepository } from '@backend/modules/weather/repositories/drizzle-weather-notification.repository'
import { DrizzleWordleNotificationRepository } from '@backend/modules/wordle/repositories/drizzle-wordle-notification.repository'
import { seedUser } from './helpers/fixtures'
import { setupIntegrationSuite } from './helpers/suite'
import type { DrizzleService } from '@backend/database/drizzle.service'

setupIntegrationSuite('Notification repositories (integration)', ({ db }) => {
  const drizzle = { db } as unknown as DrizzleService
  const chats = new DrizzleTelegramChatRepository(drizzle)
  const weather = new DrizzleWeatherNotificationRepository(drizzle)
  const wordle = new DrizzleWordleNotificationRepository(drizzle)

  it('upserts telegram chats, reassigns a chat id to a new user, and deletes by user/chat', async () => {
    const alice = await seedUser(db, 'alice')
    const bob = await seedUser(db, 'bob')

    const created = await chats.upsert({
      userId: alice.id,
      chatId: 'chat-100',
      telegramUsername: 'alice_tg',
    })
    expect(created.chatId).toBe('chat-100')
    expect((await chats.findByUserId(alice.id))?.telegramUsername).toBe('alice_tg')
    expect((await chats.findByChatId('chat-100'))?.userId).toBe(alice.id)

    // Updating the same user replaces chatId & username in place.
    await chats.upsert({ userId: alice.id, chatId: 'chat-200', telegramUsername: 'alice_new' })
    expect((await chats.findByUserId(alice.id))?.chatId).toBe('chat-200')
    expect(await chats.findByChatId('chat-100')).toBeNull()

    // Rebinding an already linked chatId to another user detaches the previous owner.
    await chats.upsert({ userId: bob.id, chatId: 'chat-200', telegramUsername: 'bob_tg' })
    expect(await chats.findByUserId(alice.id)).toBeNull()
    expect((await chats.findByChatId('chat-200'))?.userId).toBe(bob.id)

    await chats.upsert({ userId: alice.id, chatId: 'chat-300', telegramUsername: null })
    await chats.deleteByUserId(alice.id)
    expect(await chats.findByChatId('chat-300')).toBeNull()
  })

  it('serializes concurrent telegram chat upserts for the same chatId', async () => {
    const alice = await seedUser(db, 'tg-race-alice')
    const bob = await seedUser(db, 'tg-race-bob')

    await Promise.all([
      chats.upsert({ userId: alice.id, chatId: 'chat-shared', telegramUsername: 'alice' }),
      chats.upsert({ userId: bob.id, chatId: 'chat-shared', telegramUsername: 'bob' }),
    ])

    const owner = await chats.findByChatId('chat-shared')
    expect(owner).not.toBeNull()
    expect([alice.id, bob.id]).toContain(owner!.userId)
    const otherId = owner!.userId === alice.id ? bob.id : alice.id
    expect(await chats.findByUserId(otherId)).toBeNull()
  })

  it('stores weather subscriptions and returns only enabled rows joined with telegram chats', async () => {
    const linked = await seedUser(db, 'weather-linked')
    const unlinked = await seedUser(db, 'weather-unlinked')
    await chats.upsert({ userId: linked.id, chatId: 'chat-w1', telegramUsername: 'w_user' })

    const baseData = {
      enabled: true,
      extended: false,
      cityId: 479561,
      cityName: 'Уфа',
      region: 'Башкортостан',
      latitude: 54.73,
      longitude: 55.97,
      timezone: 'Asia/Yekaterinburg',
      sendTime: '08:00',
    }

    await weather.upsert(linked.id, baseData)
    await weather.upsert(unlinked.id, baseData)

    const active = await weather.findAllEnabledWithChats()
    expect(active).toHaveLength(1)
    expect(active[0]).toMatchObject({
      userId: linked.id,
      chatId: 'chat-w1',
      telegramUsername: 'w_user',
      cityName: 'Уфа',
      extended: false,
    })

    const updated = await weather.upsert(linked.id, {
      ...baseData,
      extended: true,
      sendTime: '09:30',
    })
    expect(updated.extended).toBe(true)
    expect(updated.sendTime).toBe('09:30')

    const disabled = await weather.setEnabled(linked.id, false)
    expect(disabled?.enabled).toBe(false)
    expect(await weather.findAllEnabledWithChats()).toEqual([])
    expect(await weather.setEnabled('missing-user', true)).toBeNull()
  })

  it('manages wordle notification settings and queries finished/won daily games', async () => {
    const winner = await seedUser(db, 'wordle-winner')
    const loser = await seedUser(db, 'wordle-loser')
    const playing = await seedUser(db, 'wordle-playing')

    await chats.upsert({ userId: winner.id, chatId: 'chat-wd1', telegramUsername: 'win_tg' })

    const created = await wordle.upsert(winner.id)
    const idempotent = await wordle.upsert(winner.id)
    expect(idempotent.userId).toBe(created.userId)

    const patched = await wordle.updateSettings(winner.id, {
      morningEnabled: true,
      morningTime: '11:30',
    })
    expect(patched.morningEnabled).toBe(true)
    expect(patched.morningTime).toBe('11:30')

    // updateSettings also creates a row when none exists yet.
    const createdViaPatch = await wordle.updateSettings(loser.id, {
      eveningEnabled: true,
      eveningTime: '21:00',
    })
    expect(createdViaPatch.eveningEnabled).toBe(true)
    expect(createdViaPatch.eveningTime).toBe('21:00')

    const disabledUser = await seedUser(db, 'wordle-disabled')
    await chats.upsert({ userId: disabledUser.id, chatId: 'chat-wd2', telegramUsername: 'off_tg' })
    await wordle.updateSettings(disabledUser.id, {
      morningEnabled: false,
      eveningEnabled: false,
    })

    const withChats = await wordle.findAllEnabledWithChats()
    expect(withChats).toHaveLength(1)
    expect(withChats[0]?.chatId).toBe('chat-wd1')

    await db.insert(wordleGames).values([
      {
        id: crypto.randomUUID(),
        userId: winner.id,
        date: '2026-12-20',
        answer: 'слово',
        guesses: ['слово'],
        status: WordleGameStatus.WON,
      },
      {
        id: crypto.randomUUID(),
        userId: loser.id,
        date: '2026-12-20',
        answer: 'слово',
        guesses: ['кокос', 'птица'],
        status: WordleGameStatus.LOST,
      },
      {
        id: crypto.randomUUID(),
        userId: playing.id,
        date: '2026-12-20',
        answer: 'слово',
        status: WordleGameStatus.IN_PROGRESS,
      },
    ])

    expect(await wordle.findUserIdsWonOnDate('2026-12-20')).toEqual([winner.id])
    expect((await wordle.findUserIdsFinishedOnDate('2026-12-20')).sort()).toEqual(
      [winner.id, loser.id].sort(),
    )

    const finishedGames = await wordle.findFinishedGamesByUserIds([winner.id, loser.id, playing.id])
    expect(
      finishedGames
        .map((g) => ({ userId: g.userId, attempts: g.attempts }))
        .sort((a, b) => a.userId.localeCompare(b.userId)),
    ).toEqual(
      [
        { userId: winner.id, attempts: 1 },
        { userId: loser.id, attempts: 2 },
      ].sort((a, b) => a.userId.localeCompare(b.userId)),
    )
    expect(await wordle.findFinishedGamesByUserIds([])).toEqual([])
  })
})

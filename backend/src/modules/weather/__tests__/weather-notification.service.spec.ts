import { describe, expect, it, mock } from 'bun:test'
import { createMock } from '@backend/__tests__/helpers/mock-factory'
import { LlmService } from '@backend/modules/llm/llm.service'
import { TelegramBotService } from '@backend/modules/telegram/telegram-bot.service'
import { TelegramLinkService } from '@backend/modules/telegram/telegram-link.service'
import { HolidaysService } from '@backend/modules/weather/holidays.service'
import { OpenMeteoService } from '@backend/modules/weather/open-meteo.service'
import { DrizzleWeatherNotificationRepository } from '@backend/modules/weather/repositories/drizzle-weather-notification.repository'
import {
  WEATHER_LLM_UNAVAILABLE_TEXT,
  formatWeatherHeader,
} from '@backend/modules/weather/weather-notification.prompt'
import {
  WeatherNotificationService,
  parseWeatherCommandArgs,
} from '@backend/modules/weather/weather-notification.service'
import type {
  WeatherCity,
  WeatherDailyForecast,
} from '@backend/modules/weather/entities/weather-notification.entity'
import type { RedisClient } from 'bun'

const BOT_INFO = {
  id: 1,
  is_bot: true,
  first_name: 'GMDB',
  username: 'gmdb_bot',
} as never

const CITY_EKB: WeatherCity = {
  id: 1486209,
  name: 'Екатеринбург',
  region: 'Свердловская область, Россия',
  country: 'Россия',
  latitude: 56.8519,
  longitude: 60.6122,
  timezone: 'Asia/Yekaterinburg',
  utcOffset: 'UTC+5',
  population: 1_495_066,
}

const FORECAST: WeatherDailyForecast = {
  date: '2026-12-05',
  timezone: 'Asia/Yekaterinburg',
  tempMin: -7,
  tempMax: -2,
  feelsLikeMin: -11,
  feelsLikeMax: -6,
  condition: 'снег',
  precipitationProbability: 70,
  rainMm: 0,
  snowCm: 2.5,
  windMaxMs: 6,
  windGustsMs: 11,
  uvIndexMax: 0.5,
  morning: { temp: -7, feelsLike: -11, precipitationProbability: 50, condition: 'снег' },
  afternoon: { temp: -2, feelsLike: -6, precipitationProbability: 70, condition: 'снег' },
  evening: { temp: -5, feelsLike: -9, precipitationProbability: 40, condition: 'пасмурно' },
}

function makeSub(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 1,
    userId: 'user-1',
    chatId: '42',
    telegramUsername: 'ivan',
    enabled: true,
    extended: false,
    cityId: CITY_EKB.id,
    cityName: CITY_EKB.name,
    region: CITY_EKB.region,
    latitude: CITY_EKB.latitude,
    longitude: CITY_EKB.longitude,
    timezone: CITY_EKB.timezone,
    sendTime: '08:00',
    createdAt: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

function makeRedisMock() {
  const store = new Map<string, string>()
  const redis = {
    store,
    send: mock(async (cmd: string, args: string[]) => {
      if (cmd === 'SET') {
        const hasNx = args.includes('NX')
        if (hasNx && store.has(args[0]!)) return null
        store.set(args[0]!, args[1]!)
        return 'OK'
      }
      if (cmd === 'GET') return store.get(args[0]!) ?? null
      if (cmd === 'GETDEL') {
        const val = store.get(args[0]!) ?? null
        store.delete(args[0]!)
        return val
      }
      if (cmd === 'DEL') {
        store.delete(args[0]!)
        return 1
      }
      if (cmd === 'INCR') {
        const next = Number(store.get(args[0]!) ?? '0') + 1
        store.set(args[0]!, String(next))
        return next
      }
      if (cmd === 'EVAL') {
        const key = args[2]!
        const ttlMs = Number(args[3] ?? '60000')
        const next = Number(store.get(key) ?? '0') + 1
        store.set(key, String(next))
        return [next, ttlMs]
      }
      return 'OK'
    }),
  }
  return redis
}

function createHarness() {
  const telegram = new TelegramBotService({
    token: '123:abc',
    webhookUrl: 'https://example.test/api/telegram/webhook',
    webhookSecret: 'secret_123',
    botInfo: BOT_INFO,
    fetch: (() => Promise.reject(new Error('no network'))) as unknown as typeof fetch,
  })
  const sent: Array<{ chatId: string; text: string; buttons?: unknown }> = []
  const edited: Array<{ chatId: string; messageId: number; text: string }> = []
  telegram.sendMessage = mock(async (chatId: string, text: string, buttons?: unknown) => {
    sent.push({ chatId, text, buttons })
    return true
  })
  telegram.editMessageText = mock(async (chatId: string, messageId: number, text: string) => {
    edited.push({ chatId, messageId, text })
    return true
  })

  const telegramLink = createMock(TelegramLinkService)
  telegramLink.isAvailable = mock(() => true)
  telegramLink.getChatByUserId = mock(() =>
    Promise.resolve({
      id: 1,
      userId: 'user-1',
      chatId: '42',
      telegramUsername: 'ivan',
      createdAt: '',
    }),
  )
  telegramLink.getChatByChatId = mock(() =>
    Promise.resolve({
      id: 1,
      userId: 'user-1',
      chatId: '42',
      telegramUsername: 'ivan',
      createdAt: '',
    }),
  )
  telegramLink.resolveUserId = mock(() => Promise.resolve('user-1'))
  telegramLink.resolveOrBindUser = mock(() =>
    Promise.resolve({
      id: 1,
      userId: 'user-1',
      chatId: '42',
      telegramUsername: 'ivan',
      createdAt: '',
    }),
  )

  const subscriptions = createMock(DrizzleWeatherNotificationRepository)
  subscriptions.findByUserId = mock(() => Promise.resolve(null))
  subscriptions.findAllEnabledWithChats = mock(() => Promise.resolve([]))
  subscriptions.upsert = mock((userId, data) =>
    Promise.resolve({ id: 1, userId, createdAt: '2026-12-01T00:00:00Z', ...data }),
  )

  const openMeteo = createMock(OpenMeteoService)
  openMeteo.searchCities = mock(() => Promise.resolve([CITY_EKB]))
  openMeteo.getCityById = mock(() => Promise.resolve(CITY_EKB))
  openMeteo.getDailyForecast = mock(() => Promise.resolve(FORECAST))

  const holidays = createMock(HolidaysService)
  holidays.getHolidays = mock(() => Promise.resolve(['Всемирный день ниндзя', 'День пряника']))

  const llm = createMock(LlmService)
  llm.isConfigured = mock(() => true)
  llm.complete = mock(() => Promise.resolve('В День пряника грех не надеть шапку и зайти за чаем.'))

  const redis = makeRedisMock()
  const service = new WeatherNotificationService(
    telegram,
    telegramLink,
    subscriptions,
    openMeteo,
    holidays,
    llm,
    redis as unknown as RedisClient,
  )

  return {
    service,
    telegram,
    telegramLink,
    subscriptions,
    openMeteo,
    holidays,
    llm,
    redis,
    sent,
    edited,
  }
}

function textUpdate(text: string) {
  return {
    update_id: 1,
    message: {
      message_id: 10,
      date: 1_760_000_000,
      text,
      chat: { id: 42, type: 'private' },
      from: { id: 7, is_bot: false, first_name: 'Иван', username: 'ivan' },
    },
  }
}

describe('WeatherNotificationService', () => {
  it('parses /weather command args with optional HH:MM at the end', () => {
    expect(parseWeatherCommandArgs('Екатеринбург 08:30')).toEqual({
      cityQuery: 'Екатеринбург',
      sendTime: '08:30',
    })
    expect(parseWeatherCommandArgs('Санкт-Петербург')).toEqual({
      cityQuery: 'Санкт-Петербург',
      sendTime: null,
    })
  })

  it('prepares weather 3 minutes early and sends cached text at sendTime with dedup', async () => {
    const { service, subscriptions, llm, sent } = createHarness()
    subscriptions.findAllEnabledWithChats = mock(() => Promise.resolve([makeSub() as never]))

    // 07:57 UTC+5 -> прегенерация
    await service.runTick(new Date('2026-12-05T02:57:00.000Z'))
    expect(llm.complete).toHaveBeenCalledTimes(1)
    expect(sent).toHaveLength(0)

    // 08:00 UTC+5 -> отправка из кэша без повторного вызова LLM
    await service.runTick(new Date('2026-12-05T03:00:00.000Z'))
    expect(llm.complete).toHaveBeenCalledTimes(1)
    expect(sent).toHaveLength(1)
    expect(sent[0]?.text).toBe(
      'Екатеринбург: −7…−2° (ощущ. −11…−6°), снег\nВ День пряника грех не надеть шапку и зайти за чаем.',
    )

    // Повторный тик / catch-up не дублирует отправку
    await service.runCatchUp(new Date('2026-12-05T03:15:00.000Z'))
    expect(sent).toHaveLength(1)
  })

  it('formats extended weather header with morning, day, evening, wind and excludes night', async () => {
    const { service, subscriptions, llm, sent } = createHarness()
    subscriptions.findAllEnabledWithChats = mock(() =>
      Promise.resolve([makeSub({ extended: true }) as never]),
    )

    await service.runTick(new Date('2026-12-05T03:00:00.000Z'))

    expect(sent).toHaveLength(1)
    expect(sent[0]?.text).toBe(
      [
        'Екатеринбург · 5 декабря, суббота',
        'Утро: −7° (ощущ. −11°), снег · осадки 50%',
        'День: −2° (ощущ. −6°), снег · осадки 70%',
        'Вечер: −5° (ощущ. −9°), пасмурно · осадки 40%',
        'Ветер: до 6 м/с (порывы 11 м/с)',
        '',
        'В День пряника грех не надеть шапку и зайти за чаем.',
      ].join('\n'),
    )
    expect(sent[0]?.text).not.toContain('Ночь')

    // Проверяем, что в LLM не уходит название города — шапка собирается кодом
    const firstCallMessages = (llm.complete as ReturnType<typeof mock>).mock.calls[0]?.[0] as
      | Array<{ role: string; content: string }>
      | undefined
    const userPayload = JSON.parse(firstCallMessages?.[1]?.content ?? '{}') as Record<
      string,
      unknown
    >
    expect(userPayload.city).toBeUndefined()
  })

  it('uses daytime temperatures from dayparts instead of night lows in standard header', () => {
    const header = formatWeatherHeader({
      cityName: 'Екатеринбург',
      localDate: '2026-12-05',
      extended: false,
      forecast: {
        ...FORECAST,
        tempMin: -18,
        feelsLikeMin: -24,
        morning: { temp: -10, feelsLike: -14, precipitationProbability: 10, condition: 'ясно' },
        afternoon: { temp: -8, feelsLike: -11, precipitationProbability: 0, condition: 'ясно' },
        evening: { temp: -9, feelsLike: -13, precipitationProbability: 10, condition: 'ясно' },
      },
    })

    expect(header).toBe('Екатеринбург: −10…−8° (ощущ. −14…−11°), снег')
  })

  it('sends deterministic weather header without remark when LLM is unavailable', async () => {
    const { service, subscriptions, llm, sent } = createHarness()
    subscriptions.findAllEnabledWithChats = mock(() => Promise.resolve([makeSub() as never]))
    llm.isConfigured = mock(() => false)

    await service.runTick(new Date('2026-12-05T03:00:00.000Z'))

    expect(sent).toHaveLength(1)
    expect(sent[0]?.text).toBe('Екатеринбург: −7…−2° (ощущ. −11…−6°), снег')
  })

  it('sends fallback notice when Open-Meteo forecast is unavailable', async () => {
    const { service, subscriptions, openMeteo, sent } = createHarness()
    subscriptions.findAllEnabledWithChats = mock(() => Promise.resolve([makeSub() as never]))
    openMeteo.getDailyForecast = mock(() => Promise.resolve(null))

    await service.runTick(new Date('2026-12-05T03:00:00.000Z'))

    expect(sent).toHaveLength(1)
    expect(sent[0]?.text).toBe(WEATHER_LLM_UNAVAILABLE_TEXT)
  })

  it('retries once when LLM remark exceeds soft max length and keeps exact weather header', async () => {
    const { service, subscriptions, llm, sent } = createHarness()
    subscriptions.findAllEnabledWithChats = mock(() => Promise.resolve([makeSub() as never]))
    let call = 0
    llm.complete = mock(async () => {
      call += 1
      return call === 1 ? 'А'.repeat(220) : 'Бери шапку.'
    })

    await service.runTick(new Date('2026-12-05T03:00:00.000Z'))

    expect(llm.complete).toHaveBeenCalledTimes(2)
    expect(sent[0]?.text).toBe('Екатеринбург: −7…−2° (ощущ. −11…−6°), снег\nБери шапку.')
  })

  it('validates cityId via Open-Meteo and updates extended mode on updateSettings', async () => {
    const { service, openMeteo, subscriptions, redis } = createHarness()
    openMeteo.getCityById = mock(() => Promise.resolve(null))

    await expect(service.updateSettings('user-1', { cityId: 999_999 })).rejects.toThrow(
      'Город не найден',
    )

    openMeteo.getCityById = mock(() => Promise.resolve(CITY_EKB))
    const status = await service.updateSettings('user-1', {
      cityId: CITY_EKB.id,
      sendTime: '09:15',
      extended: true,
    })
    expect(subscriptions.upsert).toHaveBeenCalledTimes(1)
    expect(status.cityName).toBe('Екатеринбург')
    expect(status.sendTime).toBe('09:15')
    expect(status.utcOffset).toBe('UTC+5')
    expect(status.extended).toBe(true)

    subscriptions.findByUserId = mock(() => Promise.resolve(makeSub({ extended: true }) as never))
    const toggled = await service.updateSettings('user-1', { extended: false })
    expect(toggled.extended).toBe(false)
    expect(redis.send).toHaveBeenCalledWith('DEL', expect.any(Array))
  })

  it('shows inline buttons for ambiguous cities and saves on callback click', async () => {
    const { telegram, openMeteo, subscriptions, sent, edited } = createHarness()
    const kirov1: WeatherCity = {
      ...CITY_EKB,
      id: 548391,
      name: 'Киров',
      region: 'Кировская область, Россия',
      timezone: 'Europe/Kirov',
      utcOffset: 'UTC+3',
      population: 500_000,
    }
    const kirov2: WeatherCity = {
      ...CITY_EKB,
      id: 548389,
      name: 'Киров',
      region: 'Калужская область, Россия',
      timezone: 'Europe/Moscow',
      utcOffset: 'UTC+3',
      population: 30_000,
    }
    openMeteo.searchCities = mock(() => Promise.resolve([kirov1, kirov2]))
    openMeteo.getCityById = mock(() => Promise.resolve(kirov2))

    await telegram.handleUpdate(textUpdate('/weather Киров 08:30'))

    expect(subscriptions.upsert).not.toHaveBeenCalled()
    expect(sent[0]?.text).toContain('несколько вариантов')
    expect(Array.isArray(sent[0]?.buttons)).toBe(true)

    await telegram.handleUpdate({
      update_id: 2,
      callback_query: {
        id: 'cb-1',
        from: { id: 7, is_bot: false, first_name: 'Иван', username: 'ivan' },
        data: 'wcity:548389:08:30',
        message: {
          message_id: 55,
          date: 1_760_000_001,
          chat: { id: 42, type: 'private' },
        },
      },
    })

    expect(openMeteo.getCityById).toHaveBeenCalledWith(548389)
    expect(subscriptions.upsert).toHaveBeenCalledTimes(1)
    expect(edited[0]?.text).toContain('Калужская область')
  })

  it('handles /weather now and /weather off commands', async () => {
    const { telegram, subscriptions, sent } = createHarness()
    subscriptions.findByUserId = mock(() => Promise.resolve(makeSub() as never))

    await telegram.handleUpdate(textUpdate('/weather now'))
    expect(sent[0]?.text).toContain('День пряника')

    await telegram.handleUpdate(textUpdate('/weather off'))
    expect(subscriptions.setEnabled).toHaveBeenCalledWith('user-1', false)
    expect(sent[1]?.text).toContain('на паузу')
  })

  it('does not re-bind disconnected Telegram chat on /weather, /weather now, or /weather off', async () => {
    const { telegram, telegramLink, subscriptions, sent } = createHarness()
    telegramLink.getChatByChatId = mock(() => Promise.resolve(null))
    telegramLink.resolveUserId = mock(() => Promise.resolve('user-1'))
    subscriptions.findByUserId = mock(() => Promise.resolve(makeSub({ enabled: true }) as never))

    await telegram.handleUpdate(textUpdate('/weather'))
    expect(sent[0]?.text).toContain('на паузе')

    await telegram.handleUpdate(textUpdate('/weather now'))
    expect(sent[1]?.text).toContain('День пряника')

    await telegram.handleUpdate(textUpdate('/weather off'))
    expect(subscriptions.setEnabled).toHaveBeenCalledWith('user-1', false)
    expect(sent[2]?.text).toContain('и так выключена')

    expect(telegramLink.resolveOrBindUser).not.toHaveBeenCalled()
  })

  it('defaults telegram bot setup to standard mode and preserves extended when updating time', async () => {
    const { telegram, subscriptions } = createHarness()

    await telegram.handleUpdate(textUpdate('/weather Екатеринбург 08:30'))
    expect(subscriptions.upsert).toHaveBeenLastCalledWith(
      'user-1',
      expect.objectContaining({ extended: false, sendTime: '08:30' }),
    )

    subscriptions.findByUserId = mock(() => Promise.resolve(makeSub({ extended: true }) as never))
    await telegram.handleUpdate(textUpdate('/weather time 09:00'))
    expect(subscriptions.upsert).toHaveBeenLastCalledWith(
      'user-1',
      expect.objectContaining({ extended: true, sendTime: '09:00' }),
    )
  })

  it('generates admin preview without requiring a telegram chat and optionally sends it', async () => {
    const { service, telegramLink, sent } = createHarness()
    telegramLink.getChatByUserId = mock(() => Promise.resolve(null))

    const preview = await service.preview('admin-1', {
      city: 'Екатеринбург',
      date: '2026-12-05',
      focus: 'holiday',
      extended: true,
    })

    expect(preview).toMatchObject({
      city: 'Екатеринбург',
      date: '2026-12-05',
      focus: 'holiday',
      extended: true,
      llmUsed: true,
      holidays: ['Всемирный день ниндзя', 'День пряника'],
      sent: false,
    })
    expect(preview.text).toContain('Утро:')
    expect(preview.text).toContain('День:')
    expect(preview.text).toContain('Вечер:')
    expect(preview.length).toBe(preview.text.length)
    expect(sent).toHaveLength(0)

    telegramLink.getChatByUserId = mock(() =>
      Promise.resolve({
        id: 1,
        userId: 'admin-1',
        chatId: '99',
        telegramUsername: 'adm',
        createdAt: '',
      }),
    )
    const sentPreview = await service.preview('admin-1', {
      city: 'Екатеринбург',
      date: '2026-12-05',
      send: true,
    })
    expect(sentPreview.sent).toBe(true)
    expect(sent[0]?.chatId).toBe('99')
  })

  it('fails closed when Redis errors while claiming deduplication lock', async () => {
    const { service, redis } = createHarness()
    redis.send = mock(() => Promise.reject(new Error('redis down')))

    expect(await service['claimKey']('weather:notify:2026-12-05:user-1', 3600)).toBe(false)
  })
})

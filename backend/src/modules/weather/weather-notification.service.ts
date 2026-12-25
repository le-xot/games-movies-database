import {
  type WeatherNotificationSubscriptionRecord,
  type WeatherNotificationSubscriptionWithChat,
} from '@backend/modules/weather/repositories/drizzle-weather-notification.repository'
import {
  WEATHER_LLM_UNAVAILABLE_TEXT,
  WEATHER_SOFT_MAX_LENGTH,
  buildShortenMessages,
  buildWeatherPromptMessages,
  composeWeatherMessage,
  formatWeatherHeader,
  pickDailyFocus,
  sanitizeLlmWeatherText,
} from '@backend/modules/weather/weather-notification.prompt'
import {
  DEFAULT_WEATHER_SEND_TIME,
  formatUtcOffset,
  getCatchUpTargetDate,
  getLocalClock,
  getPrepareTargetDate,
  getSendTargetDate,
  normalizeSendTime,
} from '@backend/modules/weather/weather-notification.schedule'
import { BadRequestError, NotFoundError, TooManyRequestsError } from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'
import { hitRateLimit } from '@backend/utils/rate-limit'
import { redisSend } from '@backend/utils/redis'
import type { LlmService } from '@backend/modules/llm/llm.service'
import type { TelegramNotificationChatRecord } from '@backend/modules/telegram/repositories/drizzle-telegram-chat.repository'
import type { TelegramBotService } from '@backend/modules/telegram/telegram-bot.service'
import type {
  TelegramCallbackContext,
  TelegramCommandContext,
} from '@backend/modules/telegram/telegram-bot.types'
import type { TelegramLinkService } from '@backend/modules/telegram/telegram-link.service'
import type {
  WeatherCity,
  WeatherNotificationStatus,
  WeatherNotificationUpdate,
  WeatherPreviewFocus,
  WeatherPreviewInput,
  WeatherPreviewResult,
} from '@backend/modules/weather/entities/weather-notification.entity'
import type { HolidaysService } from '@backend/modules/weather/holidays.service'
import type { OpenMeteoService } from '@backend/modules/weather/open-meteo.service'
import type { DrizzleWeatherNotificationRepository } from '@backend/modules/weather/repositories/drizzle-weather-notification.repository'
import type { RedisClient } from 'bun'

export const WEATHER_DEDUP_KEY_PREFIX = 'weather:notify'
export const WEATHER_DEDUP_TTL_SECONDS = 172_800
export const WEATHER_PREPARE_LOCK_PREFIX = 'weather:prepare:lock'
export const WEATHER_PREPARED_TEXT_PREFIX = 'weather:prepared'
export const WEATHER_PREPARED_TTL_SECONDS = 7_200
export const WEATHER_CITY_CALLBACK_PREFIX = 'wcity:'
const WEATHER_NOW_RATE_PREFIX = 'weather:now:rl'
const WEATHER_NOW_RATE_LIMIT = 5
const WEATHER_NOW_RATE_WINDOW_SECONDS = 60
const WEATHER_TEST_DAILY_PREFIX = 'weather:test:daily'
const WEATHER_TEST_DAILY_LIMIT = 10
const WEATHER_TEST_DAILY_WINDOW_MS = 24 * 60 * 60 * 1000
const MAX_INLINE_CITY_OPTIONS = 4
const DEFAULT_PREVIEW_CITY = 'Уфа'
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function formatCityLabel(cityName: string, region: string | null, utcOffset: string): string {
  return region ? `${cityName} (${region} · ${utcOffset})` : `${cityName} (${utcOffset})`
}

function isAmbiguousCityMatch(cities: WeatherCity[]): boolean {
  if (cities.length <= 1) return false
  const first = cities[0]
  if (!first) return false
  const normalizedFirst = first.name.toLowerCase()
  const sameNameCount = cities.filter((city) => city.name.toLowerCase() === normalizedFirst).length
  if (sameNameCount > 1) return true
  const second = cities[1]
  if (!second) return false
  // Если первый город не явно доминирует по населению — даём выбрать пользователю.
  return (
    first.population < 500_000 && second.population > 0 && first.population < second.population * 5
  )
}

export function parseWeatherCommandArgs(raw: string): {
  cityQuery: string
  sendTime: string | null
} {
  const trimmed = raw.trim()
  const timeAtEnd = /\s+([01]\d|2[0-3]):([0-5]\d)$/.exec(trimmed)
  if (timeAtEnd) {
    const cityQuery = trimmed.slice(0, timeAtEnd.index).trim()
    const sendTime = `${timeAtEnd[1]}:${timeAtEnd[2]}`
    return { cityQuery, sendTime }
  }
  return { cityQuery: trimmed, sendTime: null }
}

export class WeatherNotificationService {
  private readonly logger = new Logger(WeatherNotificationService.name)

  constructor(
    private readonly telegram: TelegramBotService,
    private readonly telegramLink: TelegramLinkService,
    private readonly subscriptions: DrizzleWeatherNotificationRepository,
    private readonly openMeteo: OpenMeteoService,
    private readonly holidays: HolidaysService,
    private readonly llm: LlmService,
    private readonly redis: RedisClient,
  ) {
    telegram.registerCommand('weather', 'Настроить ежедневный прогноз погоды', (context) =>
      this.handleWeatherCommand(context),
    )
    telegram.registerCallbackHandler((context) => this.handleCityCallback(context))
  }

  async searchCities(query: string): Promise<WeatherCity[]> {
    return await this.openMeteo.searchCities(query)
  }

  async getStatus(userId: string): Promise<WeatherNotificationStatus> {
    const [chat, subscription] = await Promise.all([
      this.telegramLink.getChatByUserId(userId),
      this.subscriptions.findByUserId(userId),
    ])
    return this.toStatus(chat, subscription)
  }

  async updateSettings(
    userId: string,
    input: WeatherNotificationUpdate,
  ): Promise<WeatherNotificationStatus> {
    const chat = await this.telegramLink.getChatByUserId(userId)
    if (!chat) throw new NotFoundError('Telegram не подключён')

    const existing = await this.subscriptions.findByUserId(userId)

    let normalizedTime: string | undefined
    if (input.sendTime !== undefined) {
      const parsed = normalizeSendTime(input.sendTime)
      if (!parsed) throw new BadRequestError('Некорректный формат времени (ЧЧ:ММ)')
      normalizedTime = parsed
    }

    let resolvedCity: WeatherCity | null = null
    if (input.cityId !== undefined) {
      resolvedCity = await this.openMeteo.getCityById(input.cityId)
      if (!resolvedCity) throw new BadRequestError('Город не найден')
    }

    if (!existing && !resolvedCity) {
      throw new BadRequestError('Сначала выбери город')
    }

    const extended = input.extended ?? existing?.extended ?? false
    const extendedChanged = input.extended !== undefined && input.extended !== existing?.extended

    const updated = await this.subscriptions.upsert(userId, {
      enabled: input.enabled ?? existing?.enabled ?? true,
      extended,
      cityId: resolvedCity?.id ?? existing!.cityId,
      cityName: resolvedCity?.name ?? existing!.cityName,
      region: resolvedCity ? resolvedCity.region : existing!.region,
      latitude: resolvedCity?.latitude ?? existing!.latitude,
      longitude: resolvedCity?.longitude ?? existing!.longitude,
      timezone: resolvedCity?.timezone ?? existing!.timezone,
      sendTime: normalizedTime ?? existing?.sendTime ?? DEFAULT_WEATHER_SEND_TIME,
    })

    if (resolvedCity || normalizedTime || extendedChanged) {
      const localDate = getLocalClock(new Date(), updated.timezone).date
      await this.clearPreparedText(localDate, userId)
    }

    return this.toStatus(chat, updated)
  }

  async sendTestNow(userId: string): Promise<{ ok: boolean }> {
    const chat = await this.telegramLink.getChatByUserId(userId)
    if (!chat) throw new NotFoundError('Telegram не подключён')

    const subscription = await this.subscriptions.findByUserId(userId)
    if (!subscription) throw new BadRequestError('Сначала выбери город')

    const quota = await hitRateLimit(
      this.redis,
      `${WEATHER_TEST_DAILY_PREFIX}:${userId}`,
      { ttl: WEATHER_TEST_DAILY_WINDOW_MS, limit: WEATHER_TEST_DAILY_LIMIT },
      (error) => {
        this.logger.warn(
          `Redis unavailable while checking daily weather test quota: ${String(error)}`,
        )
      },
    )
    if (!quota.allowed) {
      throw new TooManyRequestsError('Превышен дневной лимит тестовых отправок погоды', {
        'Retry-After': String(quota.retryAfterSeconds),
      })
    }

    const localDate = getLocalClock(new Date(), subscription.timezone).date
    const generated = await this.generateWeatherMessage(subscription, localDate)
    const text = generated ?? WEATHER_LLM_UNAVAILABLE_TEXT
    const ok = await this.telegram.sendMessage(chat.chatId, text)
    return { ok }
  }

  /**
   * Админский превью-прогон генерации: возвращает итоговый текст, длину,
   * выбранный фокус и спарсенные праздники без обязательной привязки Telegram.
   */
  async preview(userId: string, input: WeatherPreviewInput = {}): Promise<WeatherPreviewResult> {
    if (input.date !== undefined && !ISO_DATE_PATTERN.test(input.date)) {
      throw new BadRequestError('Некорректный формат даты (YYYY-MM-DD)')
    }

    const target = await this.resolvePreviewTarget(userId, input)
    const localDate = input.date ?? getLocalClock(new Date(), target.timezone).date
    const result = await this.generateWeatherDetailed(target, localDate, input.focus)
    const text = result.text ?? WEATHER_LLM_UNAVAILABLE_TEXT

    let sent = false
    if (input.send) {
      const chat = await this.telegramLink.getChatByUserId(userId)
      if (!chat) throw new NotFoundError('Telegram не подключён')
      sent = await this.telegram.sendMessage(chat.chatId, text)
    }

    return {
      city: target.cityName,
      date: localDate,
      focus: result.focus,
      extended: target.extended,
      text,
      length: text.length,
      llmUsed: result.llmUsed,
      holidays: result.holidays,
      sent,
    }
  }

  private async resolvePreviewTarget(
    userId: string,
    input: WeatherPreviewInput,
  ): Promise<
    Pick<
      WeatherNotificationSubscriptionRecord,
      'userId' | 'cityName' | 'latitude' | 'longitude' | 'timezone' | 'extended'
    >
  > {
    if (input.cityId !== undefined) {
      const city = await this.openMeteo.getCityById(input.cityId)
      if (!city) throw new BadRequestError('Город не найден')
      return {
        userId,
        cityName: city.name,
        latitude: city.latitude,
        longitude: city.longitude,
        timezone: city.timezone,
        extended: input.extended ?? false,
      }
    }

    if (input.city !== undefined && input.city.trim().length > 0) {
      const cities = await this.openMeteo.searchCities(input.city)
      const city = cities[0]
      if (!city) throw new BadRequestError(`Город «${input.city.trim()}» не найден`)
      return {
        userId,
        cityName: city.name,
        latitude: city.latitude,
        longitude: city.longitude,
        timezone: city.timezone,
        extended: input.extended ?? false,
      }
    }

    const existing = await this.subscriptions.findByUserId(userId)
    if (existing) {
      return {
        ...existing,
        extended: input.extended ?? existing.extended,
      }
    }

    const fallbackCities = await this.openMeteo.searchCities(DEFAULT_PREVIEW_CITY)
    const fallback = fallbackCities[0]
    if (!fallback) throw new BadRequestError('Не удалось определить город по умолчанию')

    return {
      userId,
      cityName: fallback.name,
      latitude: fallback.latitude,
      longitude: fallback.longitude,
      timezone: fallback.timezone,
      extended: input.extended ?? false,
    }
  }

  /** Ежеминутный тик от общего `Scheduler`: прегенерация (за 3 мин) + отправка. */
  async runTick(now: Date = new Date()): Promise<void> {
    const subs = await this.subscriptions.findAllEnabledWithChats()
    if (subs.length === 0) return

    const toPrepare: { sub: WeatherNotificationSubscriptionWithChat; localDate: string }[] = []
    const toSend: { sub: WeatherNotificationSubscriptionWithChat; localDate: string }[] = []

    for (const sub of subs) {
      const prepareDate = getPrepareTargetDate(now, sub.timezone, sub.sendTime)
      if (prepareDate) toPrepare.push({ sub, localDate: prepareDate })

      const sendDate = getSendTargetDate(now, sub.timezone, sub.sendTime)
      if (sendDate) toSend.push({ sub, localDate: sendDate })
    }

    if (toPrepare.length > 0) {
      await Promise.allSettled(
        toPrepare.map(({ sub, localDate }) => this.prepareFor(sub, localDate)),
      )
    }

    if (toSend.length > 0) {
      const results = await Promise.allSettled(
        toSend.map(({ sub, localDate }) => this.sendFor(sub, localDate)),
      )
      const sent = results.filter((r) => r.status === 'fulfilled' && r.value).length
      const failed = results.filter((r) => r.status === 'rejected').length
      this.logger.log(
        `🌤️ Weather (tick): recipients=${toSend.length}, sent=${sent}, failed=${failed}`,
      )
    }
  }

  /** Досылка после рестарта в пределах 60 минут от `sendTime`. */
  async runCatchUp(now: Date = new Date()): Promise<void> {
    const subs = await this.subscriptions.findAllEnabledWithChats()
    const due: { sub: WeatherNotificationSubscriptionWithChat; localDate: string }[] = []

    for (const sub of subs) {
      const localDate = getCatchUpTargetDate(now, sub.timezone, sub.sendTime)
      if (localDate) due.push({ sub, localDate })
    }

    if (due.length === 0) return

    const results = await Promise.allSettled(
      due.map(({ sub, localDate }) => this.sendFor(sub, localDate)),
    )
    const sent = results.filter((r) => r.status === 'fulfilled' && r.value).length
    const failed = results.filter((r) => r.status === 'rejected').length
    this.logger.log(
      `🌤️ Weather (catch-up): recipients=${due.length}, sent=${sent}, failed=${failed}`,
    )
  }

  private async prepareFor(
    sub: WeatherNotificationSubscriptionWithChat,
    localDate: string,
  ): Promise<void> {
    const lockKey = `${WEATHER_PREPARE_LOCK_PREFIX}:${localDate}:${sub.userId}`
    if (!(await this.claimKey(lockKey, WEATHER_PREPARED_TTL_SECONDS))) return

    const result = await this.generateWeatherDetailed(sub, localDate)
    if (!result.text || (this.llm.isConfigured() && !result.llmUsed)) {
      // Не кэшируем заглушку или сбой LLM: в минуту отправки попробуем ещё раз.
      await this.deleteKey(lockKey)
      return
    }

    await this.writePreparedText(localDate, sub.userId, result.text)
  }

  private async sendFor(
    sub: WeatherNotificationSubscriptionWithChat,
    localDate: string,
  ): Promise<boolean> {
    const dedupKey = `${WEATHER_DEDUP_KEY_PREFIX}:${localDate}:${sub.userId}`
    if (!(await this.claimKey(dedupKey, WEATHER_DEDUP_TTL_SECONDS))) return false

    const prepared = await this.consumePreparedText(localDate, sub.userId)
    const text =
      prepared ??
      (await this.generateWeatherMessage(sub, localDate)) ??
      WEATHER_LLM_UNAVAILABLE_TEXT

    let ok = false
    try {
      ok = await this.telegram.sendMessage(sub.chatId, text)
    } catch (error) {
      await this.deleteKey(dedupKey)
      throw error
    }

    if (!ok) await this.deleteKey(dedupKey)
    return ok
  }

  async generateWeatherMessage(
    subscription: Pick<
      WeatherNotificationSubscriptionRecord,
      'userId' | 'cityName' | 'latitude' | 'longitude' | 'timezone' | 'extended'
    >,
    localDate: string,
  ): Promise<string | null> {
    const result = await this.generateWeatherDetailed(subscription, localDate)
    return result.text
  }

  private async generateWeatherDetailed(
    subscription: Pick<
      WeatherNotificationSubscriptionRecord,
      'userId' | 'cityName' | 'latitude' | 'longitude' | 'timezone' | 'extended'
    >,
    localDate: string,
    forcedFocus?: WeatherPreviewFocus,
  ): Promise<{
    text: string | null
    focus: WeatherPreviewFocus
    holidays: string[]
    llmUsed: boolean
  }> {
    const [forecast, holidays] = await Promise.all([
      this.openMeteo.getDailyForecast(
        subscription.latitude,
        subscription.longitude,
        subscription.timezone,
        localDate,
      ),
      this.holidays.getHolidays(localDate),
    ])

    const focus: WeatherPreviewFocus =
      forcedFocus ??
      (forecast ? pickDailyFocus(forecast, holidays, localDate, subscription.userId) : 'joke')

    if (!forecast) {
      this.logger.warn(`Failed to fetch Open-Meteo forecast for ${subscription.cityName}`)
      return { text: null, focus, holidays, llmUsed: false }
    }

    const header = formatWeatherHeader({
      cityName: subscription.cityName,
      localDate,
      forecast,
      extended: subscription.extended,
    })

    if (!this.llm.isConfigured()) {
      this.logger.warn('LLM is not configured — sending weather without commentary')
      return { text: header, focus, holidays, llmUsed: false }
    }

    const messages = buildWeatherPromptMessages({
      localDate,
      forecast,
      holidays,
      focus,
    })

    const sessionId = `weather-${subscription.userId}`
    // При включённом thinking (например, deepseek-flash по умолчанию) reasoning_content
    // расходует общий max_tokens — слишком маленький лимит оставит пустой content.
    const maxTokens = this.llm.isThinkingDisabled() ? 160 : 2048
    const firstRaw = await this.llm.complete(messages, {
      maxTokens,
      temperature: 0.9,
      sessionId,
    })
    if (!firstRaw) return { text: header, focus, holidays, llmUsed: false }

    let remark = sanitizeLlmWeatherText(firstRaw)
    if (!remark) return { text: header, focus, holidays, llmUsed: false }

    if (remark.length > WEATHER_SOFT_MAX_LENGTH) {
      const shortenedRaw = await this.llm.complete(buildShortenMessages(remark), {
        maxTokens: this.llm.isThinkingDisabled() ? 120 : 1024,
        temperature: 0.5,
        sessionId,
      })
      if (shortenedRaw) {
        const shortened = sanitizeLlmWeatherText(shortenedRaw)
        if (shortened.length > 0 && shortened.length <= remark.length) {
          remark = shortened
        }
      }
    }

    return {
      text: composeWeatherMessage(header, remark, subscription.extended),
      focus,
      holidays,
      llmUsed: true,
    }
  }

  private async handleWeatherCommand(context: TelegramCommandContext): Promise<void> {
    const payload = context.payload?.trim() ?? ''
    const lower = payload.toLowerCase()

    if (!payload || lower === 'off' || lower === 'now') {
      const [chat, userId] = await Promise.all([
        this.telegramLink.getChatByChatId(context.chatId),
        this.telegramLink.resolveUserId(context),
      ])
      if (!userId) {
        await this.telegramLink.sendConnectRequired(context.chatId)
        return
      }

      if (!payload) {
        await this.sendCurrentStatus(context.chatId, userId, Boolean(chat))
        return
      }

      if (lower === 'off') {
        await this.handleOff(context.chatId, userId, Boolean(chat))
        return
      }

      await this.handleNow(context.chatId, userId)
      return
    }

    const chat = await this.telegramLink.resolveOrBindUser(context)
    if (!chat) {
      await this.telegramLink.sendConnectRequired(context.chatId)
      return
    }

    if (lower.startsWith('time ') || lower === 'time') {
      await this.handleTime(context.chatId, chat.userId, payload.slice(4).trim())
      return
    }

    await this.handleCitySetup(context.chatId, chat.userId, payload)
  }

  private async sendCurrentStatus(
    chatId: string,
    userId: string,
    connected: boolean,
  ): Promise<void> {
    const sub = await this.subscriptions.findByUserId(userId)
    if (!sub) {
      await this.telegram.sendMessage(
        chatId,
        [
          'Ежедневный прогноз погоды ещё не настроен.',
          'Напиши: /weather <город> [ЧЧ:ММ]',
          'Например: /weather Екатеринбург 08:00',
          'Ещё команды: /weather now, /weather time 09:00, /weather off',
        ].join('\n'),
      )
      return
    }

    const offset = formatUtcOffset(sub.timezone)
    const state = connected && sub.enabled ? `включена на ${sub.sendTime} (${offset})` : 'на паузе'
    await this.telegram.sendMessage(
      chatId,
      [
        `Погода: ${formatCityLabel(sub.cityName, sub.region, offset)} — ${state}.`,
        'Команды: /weather <город> [ЧЧ:ММ], /weather time <ЧЧ:ММ>, /weather now, /weather off',
      ].join('\n'),
    )
  }

  private async handleOff(chatId: string, userId: string, connected: boolean): Promise<void> {
    const existing = await this.subscriptions.findByUserId(userId)
    if (existing?.enabled) {
      await this.subscriptions.setEnabled(userId, false)
    }
    if (!connected || !existing || !existing.enabled) {
      await this.telegram.sendMessage(chatId, 'Рассылка погоды и так выключена.')
      return
    }
    await this.telegram.sendMessage(
      chatId,
      'Рассылка погоды поставлена на паузу. Включить снова — /weather <город> или в настройках аккаунта.',
    )
  }

  private async handleNow(chatId: string, userId: string): Promise<void> {
    const existing = await this.subscriptions.findByUserId(userId)
    if (!existing) {
      await this.telegram.sendMessage(
        chatId,
        'Сначала укажи город, например: /weather Екатеринбург 08:00',
      )
      return
    }

    if (!(await this.checkNowRateLimit(chatId))) {
      await this.telegram.sendMessage(chatId, 'Слишком часто — попробуй через минуту.')
      return
    }

    const localDate = getLocalClock(new Date(), existing.timezone).date
    const generated = await this.generateWeatherMessage(existing, localDate)
    await this.telegram.sendMessage(chatId, generated ?? WEATHER_LLM_UNAVAILABLE_TEXT)
  }

  private async handleTime(chatId: string, userId: string, rawTime: string): Promise<void> {
    const normalized = normalizeSendTime(rawTime)
    if (!normalized) {
      await this.telegram.sendMessage(
        chatId,
        'Укажи время в формате ЧЧ:ММ, например: /weather time 08:30',
      )
      return
    }

    const existing = await this.subscriptions.findByUserId(userId)
    if (!existing) {
      await this.telegram.sendMessage(
        chatId,
        `Сначала укажи город, например: /weather Екатеринбург ${normalized}`,
      )
      return
    }

    await this.subscriptions.upsert(userId, {
      enabled: true,
      extended: existing.extended,
      cityId: existing.cityId,
      cityName: existing.cityName,
      region: existing.region,
      latitude: existing.latitude,
      longitude: existing.longitude,
      timezone: existing.timezone,
      sendTime: normalized,
    })
    const localDate = getLocalClock(new Date(), existing.timezone).date
    await this.clearPreparedText(localDate, userId)

    const offset = formatUtcOffset(existing.timezone)
    await this.telegram.sendMessage(
      chatId,
      `Обновил время: ${existing.cityName}, рассылка каждый день в ${normalized} (${offset}).`,
    )
  }

  private async handleCitySetup(chatId: string, userId: string, payload: string): Promise<void> {
    const { cityQuery, sendTime } = parseWeatherCommandArgs(payload)
    if (cityQuery.length < 2) {
      await this.telegram.sendMessage(
        chatId,
        'Напиши название города, например: /weather Екатеринбург 08:00',
      )
      return
    }

    const cities = await this.openMeteo.searchCities(cityQuery)
    if (cities.length === 0) {
      await this.telegram.sendMessage(
        chatId,
        `Не нашёл город «${cityQuery}». Проверь написание или попробуй указать на русском/английском.`,
      )
      return
    }

    const existing = await this.subscriptions.findByUserId(userId)
    const targetTime = sendTime ?? existing?.sendTime ?? DEFAULT_WEATHER_SEND_TIME

    if (isAmbiguousCityMatch(cities)) {
      const options = cities.slice(0, MAX_INLINE_CITY_OPTIONS)
      const keyboard = options.map((city) => [
        {
          text: formatCityLabel(city.name, city.region, city.utcOffset),
          callbackData: `${WEATHER_CITY_CALLBACK_PREFIX}${city.id}:${targetTime}`,
        },
      ])
      await this.telegram.sendMessage(
        chatId,
        `Нашёл несколько вариантов для «${cityQuery}». Какой нужен?`,
        keyboard,
      )
      return
    }

    const chosen = cities[0]!
    await this.saveCitySubscription(userId, chosen, targetTime)
    await this.telegram.sendMessage(
      chatId,
      `Сохранил: ${formatCityLabel(chosen.name, chosen.region, chosen.utcOffset)}. Прогноз будет приходить каждый день в ${targetTime}.`,
    )
  }

  private async handleCityCallback(context: TelegramCallbackContext): Promise<boolean> {
    if (!context.data.startsWith(WEATHER_CITY_CALLBACK_PREFIX)) return false

    const body = context.data.slice(WEATHER_CITY_CALLBACK_PREFIX.length)
    const separator = body.indexOf(':')
    if (separator <= 0) return true

    const cityId = Number(body.slice(0, separator))
    const sendTime = normalizeSendTime(body.slice(separator + 1)) ?? DEFAULT_WEATHER_SEND_TIME
    if (!Number.isInteger(cityId) || cityId <= 0) return true

    const chat = await this.telegramLink.resolveOrBindUser(context)
    if (!chat) {
      await this.telegramLink.sendConnectRequired(context.chatId)
      return true
    }

    const city = await this.openMeteo.getCityById(cityId)
    if (!city) {
      await this.telegram.sendMessage(
        context.chatId,
        'Не удалось загрузить этот город — попробуй команду /weather ещё раз.',
      )
      return true
    }

    await this.saveCitySubscription(chat.userId, city, sendTime)
    const confirmation = `Сохранил: ${formatCityLabel(city.name, city.region, city.utcOffset)}. Прогноз будет приходить каждый день в ${sendTime}.`

    if (context.messageId !== null) {
      const edited = await this.telegram.editMessageText(
        context.chatId,
        context.messageId,
        confirmation,
      )
      if (edited) return true
    }
    await this.telegram.sendMessage(context.chatId, confirmation)
    return true
  }

  private async saveCitySubscription(
    userId: string,
    city: WeatherCity,
    sendTime: string,
  ): Promise<void> {
    const existing = await this.subscriptions.findByUserId(userId)
    await this.subscriptions.upsert(userId, {
      enabled: true,
      extended: existing?.extended ?? false,
      cityId: city.id,
      cityName: city.name,
      region: city.region,
      latitude: city.latitude,
      longitude: city.longitude,
      timezone: city.timezone,
      sendTime,
    })
    const localDate = getLocalClock(new Date(), city.timezone).date
    await this.clearPreparedText(localDate, userId)
  }

  private toStatus(
    chat: TelegramNotificationChatRecord | null,
    subscription: WeatherNotificationSubscriptionRecord | null,
  ): WeatherNotificationStatus {
    return {
      available: this.telegramLink.isAvailable(),
      connected: Boolean(chat),
      telegramUsername: chat?.telegramUsername ?? null,
      enabled: subscription?.enabled ?? false,
      extended: subscription?.extended ?? false,
      cityId: subscription?.cityId ?? null,
      cityName: subscription?.cityName ?? null,
      region: subscription?.region ?? null,
      timezone: subscription?.timezone ?? null,
      utcOffset: subscription ? formatUtcOffset(subscription.timezone) : null,
      sendTime: subscription?.sendTime ?? DEFAULT_WEATHER_SEND_TIME,
    }
  }

  private preparedKey(localDate: string, userId: string): string {
    return `${WEATHER_PREPARED_TEXT_PREFIX}:${localDate}:${userId}`
  }

  private async writePreparedText(localDate: string, userId: string, text: string): Promise<void> {
    try {
      await redisSend(this.redis, 'SET', [
        this.preparedKey(localDate, userId),
        text,
        'EX',
        String(WEATHER_PREPARED_TTL_SECONDS),
      ])
    } catch (error) {
      this.logger.warn(`Redis unavailable while saving weather pregeneration: ${String(error)}`)
    }
  }

  private async consumePreparedText(localDate: string, userId: string): Promise<string | null> {
    try {
      const value = await redisSend(this.redis, 'GETDEL', [this.preparedKey(localDate, userId)])
      return typeof value === 'string' && value.length > 0 ? value : null
    } catch (error) {
      this.logger.warn(`Redis unavailable while reading weather pregeneration: ${String(error)}`)
      return null
    }
  }

  private async clearPreparedText(localDate: string, userId: string): Promise<void> {
    await this.deleteKey(this.preparedKey(localDate, userId))
    await this.deleteKey(`${WEATHER_PREPARE_LOCK_PREFIX}:${localDate}:${userId}`)
  }

  private async claimKey(key: string, ttlSeconds: number): Promise<boolean> {
    try {
      const result = await redisSend(this.redis, 'SET', [key, '1', 'EX', String(ttlSeconds), 'NX'])
      return result === 'OK'
    } catch (error) {
      this.logger.warn(`Redis unavailable, skipping claim to prevent duplicates: ${String(error)}`)
      return false
    }
  }

  private async deleteKey(key: string): Promise<void> {
    try {
      await redisSend(this.redis, 'DEL', [key])
    } catch (error) {
      this.logger.warn(`Redis unavailable while deleting key ${key}: ${String(error)}`)
    }
  }

  private async checkNowRateLimit(chatId: string): Promise<boolean> {
    const key = `${WEATHER_NOW_RATE_PREFIX}:${chatId}`
    const result = await hitRateLimit(
      this.redis,
      key,
      { ttl: WEATHER_NOW_RATE_WINDOW_SECONDS * 1000, limit: WEATHER_NOW_RATE_LIMIT },
      (error) => {
        this.logger.warn(
          `Redis unavailable while checking /weather now rate limit: ${String(error)}`,
        )
      },
    )
    return result.allowed
  }
}

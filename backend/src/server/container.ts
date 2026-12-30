import { WsEvents } from '@gmdb/contract'
import { RedisClient } from 'bun'
import { DrizzleService } from '@backend/database/drizzle.service'
import { createJwtAuthenticator } from '@backend/gateway/jwt-authenticator'
import { ArtifactsService } from '@backend/modules/artifacts/artifacts.service'
import { AccountMergeService } from '@backend/modules/auth/account-merge.service'
import { AuthService } from '@backend/modules/auth/auth.service'
import { AvatarService } from '@backend/modules/avatar/avatar.service'
import { CocktailBotService } from '@backend/modules/cocktail/cocktail-bot.service'
import { CocktailService } from '@backend/modules/cocktail/cocktail.service'
import { DrizzleCocktailRepository } from '@backend/modules/cocktail/repositories/drizzle-cocktail.repository'
import { GitHubService } from '@backend/modules/github/github.service'
import { ImgService } from '@backend/modules/img/img.service'
import { DrizzleImgUrlRepository } from '@backend/modules/img/repositories/drizzle-img-url.repository'
import { KickService } from '@backend/modules/kick/kick.service'
import { LikeService } from '@backend/modules/like/like.service'
import { DrizzleLikeRepository } from '@backend/modules/like/repositories/drizzle-like.repository'
import { LimitService } from '@backend/modules/limit/limit.service'
import { DrizzleLimitRepository } from '@backend/modules/limit/repositories/drizzle-limit.repository'
import { LlmService } from '@backend/modules/llm/llm.service'
import { PrintService } from '@backend/modules/print/print.service'
import { DrizzlePrintRepository } from '@backend/modules/print/repositories/drizzle-print.repository'
import { QueueService } from '@backend/modules/queue/queue.service'
import { DrizzleQueueRepository } from '@backend/modules/queue/repositories/drizzle-queue.repository'
import { RatingService } from '@backend/modules/rating/rating.service'
import { DrizzleRatingRepository } from '@backend/modules/rating/repositories/drizzle-rating.repository'
import { RecordService } from '@backend/modules/record/record.service'
import { DrizzleRecordRepository } from '@backend/modules/record/repositories/drizzle-record.repository'
import { RecordsProvidersService } from '@backend/modules/records-providers/records-providers.service'
import { DrizzleRecordsProvidersRepository } from '@backend/modules/records-providers/repositories/drizzle-records-providers.repository'
import { S3Service } from '@backend/modules/s3/s3.service'
import { DrizzleStatsRepository } from '@backend/modules/stats/repositories/drizzle-stats.repository'
import { StatsService } from '@backend/modules/stats/stats.service'
import { SteamService } from '@backend/modules/steam/steam.service'
import { DrizzleSuggestionRepository } from '@backend/modules/suggestion/repositories/drizzle-suggestion.repository'
import { SuggestionService } from '@backend/modules/suggestion/suggestion.service'
import { DrizzleTelegramChatRepository } from '@backend/modules/telegram/repositories/drizzle-telegram-chat.repository'
import { TelegramBotService } from '@backend/modules/telegram/telegram-bot.service'
import { TelegramLinkService } from '@backend/modules/telegram/telegram-link.service'
import { TelegramService } from '@backend/modules/telegram/telegram.service'
import { TwirService } from '@backend/modules/twir/twir.service'
import { TwitchService } from '@backend/modules/twitch/twitch.service'
import { DrizzleCustomizationStatsRepository } from '@backend/modules/user/repositories/drizzle-customization-stats.repository'
import { DrizzleUserRepository } from '@backend/modules/user/repositories/drizzle-user.repository'
import { UserService } from '@backend/modules/user/user.service'
import { HolidaysService } from '@backend/modules/weather/holidays.service'
import { OpenMeteoService } from '@backend/modules/weather/open-meteo.service'
import { DrizzleWeatherNotificationRepository } from '@backend/modules/weather/repositories/drizzle-weather-notification.repository'
import { WeatherNotificationService } from '@backend/modules/weather/weather-notification.service'
import { WeatherService } from '@backend/modules/weather/weather.service'
import { DrizzleWordleDictionaryRepository } from '@backend/modules/wordle/repositories/drizzle-wordle-dictionary.repository'
import { DrizzleWordleNotificationRepository } from '@backend/modules/wordle/repositories/drizzle-wordle-notification.repository'
import { DrizzleWordleRepository } from '@backend/modules/wordle/repositories/drizzle-wordle.repository'
import { WordleLeaderboardCache } from '@backend/modules/wordle/wordle-leaderboard.cache'
import { WordleMiniAppService } from '@backend/modules/wordle/wordle-miniapp.service'
import { WordleNotificationService } from '@backend/modules/wordle/wordle-notification.service'
import { WordlePracticeService } from '@backend/modules/wordle/wordle-practice.service'
import { WordleDictionary } from '@backend/modules/wordle/wordle.dictionary'
import { WordleService } from '@backend/modules/wordle/wordle.service'
import { Lifecycle } from '@backend/server/lifecycle'
import { analyticsPorts } from '@backend/server/wiring/analytics'
import { catalogPorts } from '@backend/server/wiring/catalog'
import { cocktailPorts } from '@backend/server/wiring/cocktails'
import { integrationPorts } from '@backend/server/wiring/integrations'
import { peoplePorts } from '@backend/server/wiring/people'
import { printPorts } from '@backend/server/wiring/prints'
import { wordlePorts } from '@backend/server/wiring/wordle'
import { DomainEvents } from '@backend/utils/domain-events'
import { env } from '@backend/utils/env'
import { Logger } from '@backend/utils/logger'
import { hitRateLimit } from '@backend/utils/rate-limit'
import { Scheduler } from '@backend/utils/scheduler'
import type { GatewayDeps } from '@backend/gateway'
import type { RateLimiter } from '@backend/gateway/rate-limit'
import type { MetricsCollector } from '@backend/server/metrics'
import type { Tracer } from '@backend/utils/tracing'

export interface ContainerOptions {
  metrics?: MetricsCollector
  tracer?: Tracer
}

export interface Container {
  deps: GatewayDeps
  /** Доменная шина: через неё же идут события в WebSocket. */
  emitter: DomainEvents
  /** Переводит readiness-пробу в 503 на время drain перед остановкой. */
  markDraining(): void
  /**
   * Запускает хуки инициализации сервисов. Раньше это делал Nest; теперь
   * composition root вызывает их сам, иначе прогрев погоды, расписание
   * уведомлений и таймер уборки просто не стартуют.
   */
  init(): Promise<void>
  close(): Promise<void>
}

/**
 * Composition root: здесь и только здесь собираются сервисы и порты гейтвея.
 *
 * Сервисы — обычные классы без DI; зависимости передаются в конструктор.
 * Порты по доменам собирают `server/wiring/*`: они приводят форму запроса
 * (query/body) к аргументам сервиса, данные при этом идут как есть — сущности
 * уже отдают ISO-строки для дат.
 */
export function createContainer(options: ContainerOptions = {}): Container {
  const { metrics, tracer } = options
  const lifecycle = new Lifecycle((message) => new Logger('Lifecycle').warn(message))
  if (tracer) lifecycle.add(tracer)
  const drizzle = lifecycle.add(new DrizzleService(env.DATASOURCE_URL))
  const events = new DomainEvents()
  const s3 = lifecycle.add(
    new S3Service({
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
    }),
  )

  const avatars = lifecycle.add(new AvatarService(s3, { bucket: env.S3_BUCKET }))
  const users = lifecycle.add(
    new UserService(
      new DrizzleUserRepository(drizzle),
      events,
      avatars,
      new DrizzleCustomizationStatsRepository(drizzle),
    ),
  )
  const likes = lifecycle.add(new LikeService(new DrizzleLikeRepository(drizzle), events))
  const stats = lifecycle.add(new StatsService(new DrizzleStatsRepository(drizzle)))
  const queue = lifecycle.add(new QueueService(new DrizzleQueueRepository(drizzle)))
  const openMeteo = lifecycle.add(new OpenMeteoService())
  const weather = lifecycle.add(
    new WeatherService(openMeteo, {
      lat: env.WEATHER_LAT,
      lon: env.WEATHER_LON,
      city: env.WEATHER_CITY,
    }),
  )

  const ratingRepository = lifecycle.add(new DrizzleRatingRepository(drizzle))
  const ratings = lifecycle.add(new RatingService(ratingRepository, events))

  const twitch = lifecycle.add(
    new TwitchService({
      clientId: env.TWITCH_CLIENT_ID,
      clientSecret: env.TWITCH_CLIENT_SECRET,
      callbackUrl: env.TWITCH_CALLBACK_URL,
    }),
  )
  const providers = lifecycle.add(
    new RecordsProvidersService(new DrizzleRecordsProvidersRepository(drizzle), twitch, {
      kinopoiskApiKey: env.KINOPOISK_API,
      twitchClientId: env.TWITCH_CLIENT_ID,
    }),
  )
  const recordRepository = lifecycle.add(new DrizzleRecordRepository(drizzle))
  const imgService = lifecycle.add(
    new ImgService(
      s3,
      { bucket: env.S3_BUCKET, proxyBase: env.PROXY },
      new DrizzleImgUrlRepository(drizzle),
    ),
  )
  const records = lifecycle.add(
    new RecordService(recordRepository, providers, events, imgService, ratingRepository),
  )
  const suggestions = lifecycle.add(
    new SuggestionService(new DrizzleSuggestionRepository(drizzle), providers, events),
  )
  const limits = lifecycle.add(new LimitService(new DrizzleLimitRepository(drizzle)))
  const steam = lifecycle.add(
    new SteamService(providers, recordRepository, events, {
      apiKey: env.STEAM_API_KEY,
      steamId: env.STEAM_ID,
    }),
  )
  const artifacts = lifecycle.add(
    new ArtifactsService({
      baseUrl: env.ARTIFACTS_API_URL,
      apiToken: env.ARTIFACTS_API_TOKEN || null,
    }),
  )
  const twir = lifecycle.add(new TwirService(users, suggestions))
  const cocktails = lifecycle.add(new CocktailService(new DrizzleCocktailRepository(drizzle)))
  const prints = lifecycle.add(
    new PrintService(new DrizzlePrintRepository(drizzle), s3, { bucket: env.S3_BUCKET }),
  )

  const redisClient = new RedisClient(env.REDIS_URL)

  const dictionary = lifecycle.add(
    new WordleDictionary(new DrizzleWordleDictionaryRepository(drizzle)),
  )
  const wordle = lifecycle.add(
    new WordleService(
      new DrizzleWordleRepository(drizzle),
      dictionary,
      new WordleLeaderboardCache(),
      events,
    ),
  )
  events.on(WsEvents.UPDATE_USERS, () => {
    wordle.handleUserUpdated()
  })
  const wordlePractice = lifecycle.add(new WordlePracticeService(redisClient, dictionary))
  const telegramService = lifecycle.add(
    new TelegramService({
      clientId: env.TELEGRAM_CLIENT_ID,
      clientSecret: env.TELEGRAM_CLIENT_SECRET,
      redirectUri: env.TELEGRAM_OIDC_REDIRECT_URI,
    }),
  )
  const kick = lifecycle.add(
    new KickService({
      clientId: env.KICK_CLIENT_ID,
      clientSecret: env.KICK_CLIENT_SECRET,
      callbackUrl: env.KICK_CALLBACK_URL,
    }),
  )
  const github = lifecycle.add(
    new GitHubService({
      clientId: env.GITHUB_CLIENT_ID,
      clientSecret: env.GITHUB_CLIENT_SECRET,
      callbackUrl: env.GITHUB_CALLBACK_URL,
    }),
  )
  const authService = lifecycle.add(new AuthService(env.JWT_SECRET, users, twitch, kick, github))
  const accountMerge = lifecycle.add(new AccountMergeService(users, authService, redisClient))
  const telegramBot = lifecycle.add(
    new TelegramBotService({
      // Пустая строка из `.env.example` — это «не задано»: grammY не создаёт Bot
      // с пустым токеном, а падать на старте из-за этого приложение не должно.
      token: env.TELEGRAM_BOT_TOKEN || null,
      webhookUrl: env.TELEGRAM_BOT_WEBHOOK_URL || null,
      webhookSecret: env.TELEGRAM_BOT_WEBHOOK_SECRET || null,
    }),
  )
  const telegramLink = lifecycle.add(
    new TelegramLinkService(
      telegramBot,
      new DrizzleTelegramChatRepository(drizzle),
      users,
      redisClient,
      { appPublicUrl: env.APP_PUBLIC_URL },
    ),
  )
  // Хуков инициализации нет: команда регистрируется в конструкторе. Экземпляр
  // всё равно регистрируем, чтобы будущий хук заработал сам, а `void` гасит
  // «неиспользуемую переменную».
  void lifecycle.add(
    new CocktailBotService(telegramBot, telegramLink, cocktails, users, {
      appPublicUrl: env.APP_PUBLIC_URL,
    }),
  )
  // В конструкторе регистрирует /wordle, в bootstrap ставит кнопку меню рядом
  // с полем ввода. Создаётся раньше уведомлений, чтобы игра стояла выше них
  // в меню команд.
  void lifecycle.add(
    new WordleMiniAppService(telegramBot, telegramLink, users, wordle, {
      appPublicUrl: env.APP_PUBLIC_URL,
    }),
  )
  const wordleNotifications = lifecycle.add(
    new WordleNotificationService(
      telegramBot,
      telegramLink,
      new DrizzleWordleNotificationRepository(drizzle),
      redisClient,
      {
        appPublicUrl: env.APP_PUBLIC_URL,
        morningRaw: env.WORDLE_NOTIFY_MORNING,
        eveningRaw: env.WORDLE_NOTIFY_EVENING,
      },
    ),
  )
  const llm = lifecycle.add(
    new LlmService({
      baseUrl: env.LLM_BASE_URL || null,
      apiKey: env.LLM_API_KEY || null,
      model: env.LLM_MODEL || null,
      reasoningEffort: env.LLM_REASONING_EFFORT || null,
    }),
  )
  const holidays = lifecycle.add(new HolidaysService(redisClient))
  const weatherNotifications = lifecycle.add(
    new WeatherNotificationService(
      telegramBot,
      telegramLink,
      new DrizzleWeatherNotificationRepository(drizzle),
      openMeteo,
      holidays,
      llm,
      redisClient,
    ),
  )

  const scheduler = lifecycle
    .add(
      new Scheduler({
        onJobEnd: metrics ? (event) => metrics.recordSchedulerRun(event) : undefined,
        tracer,
      }),
    )
    .register({
      name: 'weather',
      everyMinutes: 5,
      // Сдвиг на :03/:08/… уводит запросы к Open-Meteo от пикового `:00`/`:05`
      // и не пересекается с прегенерацией уведомлений за 3 мин (`:57`/`:27`).
      offsetMinutes: 3,
      onStart: true,
      run: () => weather.refresh(),
    })
    .register({
      name: 'wordle-stale-cleanup',
      everyMinutes: 60,
      onStart: true,
      run: async (now) => {
        await wordle.runStaleCleanup(now)
      },
    })

  if (telegramBot.isConfigured()) {
    scheduler
      .register({
        name: 'wordle-notifications',
        everyMinutes: 1,
        onStart: (now) => wordleNotifications.runCatchUp(now),
        run: (now) => wordleNotifications.runTick(now),
      })
      .register({
        name: 'weather-notifications',
        everyMinutes: 1,
        onStart: (now) => weatherNotifications.runCatchUp(now),
        run: (now) => weatherNotifications.runTick(now),
      })
  } else {
    new Logger('TelegramNotifications').log(
      'Telegram notifications disabled: incomplete TELEGRAM_BOT_* configuration',
    )
  }

  // При падении Redis срабатывает каждый запрос: без троттлинга это тысячи
  // одинаковых строк в минуту.
  let lastRateLimitWarning = 0
  const RATE_LIMIT_WARNING_INTERVAL_MS = 10_000

  const rateLimit: RateLimiter = {
    hit: (key, config) =>
      hitRateLimit(redisClient, key, config, (error) => {
        metrics?.recordRateLimitRedisError()
        const now = Date.now()
        if (now - lastRateLimitWarning < RATE_LIMIT_WARNING_INTERVAL_MS) return

        lastRateLimitWarning = now
        new Logger('RateLimit').warn(`Redis unavailable, rate limit skipped: ${String(error)}`)
      }),
  }

  const auth = createJwtAuthenticator({
    secret: env.JWT_SECRET,
    users: { getById: (id) => users.getUserById(id) },
  })

  let draining = false
  const READY_CACHE_TTL_MS = 2_000
  let readyCache: { ok: boolean; expiresAt: number } | null = null
  let readyInFlight: Promise<boolean> | null = null

  async function checkReady(): Promise<boolean> {
    if (draining) return false
    const now = Date.now()
    if (readyCache && readyCache.expiresAt > now) return readyCache.ok
    if (readyInFlight) return await readyInFlight

    readyInFlight = drizzle
      .ping()
      .then((ok) => {
        readyCache = { ok, expiresAt: Date.now() + READY_CACHE_TTL_MS }
        return ok
      })
      .finally(() => {
        readyInFlight = null
      })

    return await readyInFlight
  }

  return {
    emitter: events,
    markDraining() {
      draining = true
      readyCache = null
    },
    async init() {
      await lifecycle.init()
    },
    deps: {
      ...analyticsPorts({ weather, weatherNotifications, stats, queue }),
      ...catalogPorts({ records, ratings, likes, suggestions }),
      ...peoplePorts({ users, auth, authService, accountMerge }),
      ...integrationPorts({
        limits,
        twir,
        twirApiKey: env.TWIR_API,
        images: imgService,
        avatars,
        steam,
        artifacts,
        auth: authService,
        accountMerge,
        telegram: telegramService,
        telegramBot,
        telegramLink,
        telegramBotToken: env.TELEGRAM_BOT_TOKEN,
        devLoginEnabled: env.NODE_ENV !== 'production',
        oauthConfig: {
          twitchClientId: env.TWITCH_CLIENT_ID ?? '',
          twitchCallbackUrl: env.TWITCH_CALLBACK_URL,
          kickClientId: env.KICK_CLIENT_ID ?? '',
          kickCallbackUrl: env.KICK_CALLBACK_URL ?? '',
          githubClientId:
            env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET ? env.GITHUB_CLIENT_ID : '',
          githubCallbackUrl: env.GITHUB_CALLBACK_URL ?? '',
          telegramCallbackUrl: env.TELEGRAM_CALLBACK_URL,
          production: env.NODE_ENV === 'production',
        },
      }),
      ...wordlePorts({ wordle, wordlePractice, wordleNotifications }),
      ...cocktailPorts({ cocktails }),
      ...printPorts({ prints }),
      health: {
        // Redis сознательно не проверяем: он fail-open по архитектуре,
        // а вот без Postgres реплика не должна получать трафик.
        isReady: checkReady,
      },
      rateLimit,
    },
    async close() {
      await lifecycle.close()
      redisClient.close()
    },
  }
}

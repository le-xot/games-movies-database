import { authModels, type Authenticator, requireAuthenticated } from '@backend/gateway/auth'
import { apiErrorModels, errorBody, publicErrors, standardErrors } from '@backend/gateway/errors'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { RATE_LIMITS } from '@backend/utils/rate-limits'
import { UserRole } from '@gmdb/contract'
import { Elysia, t } from 'elysia'
import type {
  WeatherCity,
  WeatherNotificationStatus,
  WeatherNotificationUpdate,
  WeatherPreviewInput,
  WeatherPreviewResult,
} from '@backend/modules/weather/entities/weather-notification.entity'

const WEATHER_PREVIEW_FOCUS = {
  clothing: 'clothing',
  holiday: 'holiday',
  joke: 'joke',
} as const

/**
 * Описание погодного ответа в TypeBox — единственный источник формы на проводе.
 * Имена моделей фиксированы контрактом `$ref`: от них зависят типы фронта.
 */
export const weatherModels = {
  WeatherMainDTO: t.Object({
    temp: t.Number(),
    feels_like: t.Number(),
    humidity: t.Number(),
    pressure: t.Number(),
  }),
  WeatherConditionDTO: t.Object({
    main: t.String(),
    description: t.String(),
  }),
  WeatherWindDTO: t.Object({
    speed: t.Number(),
  }),
  WeatherCloudsDTO: t.Object({
    all: t.Number(),
  }),
  WeatherSysDTO: t.Object({
    sunrise: t.Number(),
    sunset: t.Number(),
  }),
  WeatherDTO: t.Object({
    main: t.Ref('WeatherMainDTO'),
    weather: t.Array(t.Ref('WeatherConditionDTO')),
    wind: t.Ref('WeatherWindDTO'),
    visibility: t.Number(),
    clouds: t.Ref('WeatherCloudsDTO'),
    sys: t.Ref('WeatherSysDTO'),
    name: t.String(),
  }),
  WeatherCityDTO: t.Object({
    id: t.Number(),
    name: t.String(),
    region: t.Nullable(t.String()),
    country: t.Nullable(t.String()),
    latitude: t.Number(),
    longitude: t.Number(),
    timezone: t.String(),
    utcOffset: t.String(),
    population: t.Number(),
  }),
  WeatherNotificationsStatusDTO: t.Object({
    available: t.Boolean(),
    connected: t.Boolean(),
    telegramUsername: t.Nullable(t.String()),
    enabled: t.Boolean(),
    extended: t.Boolean(),
    cityId: t.Nullable(t.Number()),
    cityName: t.Nullable(t.String()),
    region: t.Nullable(t.String()),
    timezone: t.Nullable(t.String()),
    utcOffset: t.Nullable(t.String()),
    sendTime: t.String(),
  }),
  WeatherNotificationsUpdateDTO: t.Object({
    enabled: t.Optional(t.Boolean()),
    extended: t.Optional(t.Boolean()),
    cityId: t.Optional(t.Number()),
    sendTime: t.Optional(t.String()),
  }),
  WeatherNotificationsTestDTO: t.Object({
    ok: t.Boolean(),
  }),
  WeatherPreviewFocus: t.Enum(WEATHER_PREVIEW_FOCUS),
  WeatherPreviewRequestDTO: t.Object({
    city: t.Optional(t.String()),
    cityId: t.Optional(t.Number()),
    date: t.Optional(t.String()),
    focus: t.Optional(t.Ref('WeatherPreviewFocus')),
    extended: t.Optional(t.Boolean()),
    send: t.Optional(t.Boolean()),
  }),
  WeatherPreviewResponseDTO: t.Object({
    city: t.String(),
    date: t.String(),
    focus: t.Ref('WeatherPreviewFocus'),
    extended: t.Boolean(),
    text: t.String(),
    length: t.Number(),
    llmUsed: t.Boolean(),
    holidays: t.Array(t.String()),
    sent: t.Boolean(),
  }),
}

export type {
  WeatherCity,
  WeatherNotificationStatus,
} from '@backend/modules/weather/entities/weather-notification.entity'

/** Тип ответа собирается из статических типов схем (Ref'ы внутри модели дают unknown). */
export type WeatherResponse = {
  main: typeof weatherModels.WeatherMainDTO.static
  weather: (typeof weatherModels.WeatherConditionDTO.static)[]
  wind: typeof weatherModels.WeatherWindDTO.static
  visibility: number
  clouds: typeof weatherModels.WeatherCloudsDTO.static
  sys: typeof weatherModels.WeatherSysDTO.static
  name: string
}

/** Что гейтвею нужно от доменного слоя. Ни Nest, ни HTTP здесь нет. */
export interface WeatherReader {
  getWeatherData(): Promise<WeatherResponse | null>
}

export interface WeatherNotificationsPort {
  searchCities(query: string): Promise<WeatherCity[]>
  getStatus(userId: string): Promise<WeatherNotificationStatus>
  updateSettings(
    userId: string,
    input: WeatherNotificationUpdate,
  ): Promise<WeatherNotificationStatus>
  sendTestNow(userId: string): Promise<{ ok: boolean }>
  preview(userId: string, input: WeatherPreviewInput): Promise<WeatherPreviewResult>
}

export interface WeatherRouteDeps {
  weather: WeatherReader
  weatherNotifications: WeatherNotificationsPort
  auth: Authenticator
  rateLimit: RateLimiter
}

const USER_ROLES = [UserRole.USER, UserRole.ADMIN] as const
const ADMIN_ROLES = [UserRole.ADMIN] as const

export function weatherRoutes({
  weather,
  weatherNotifications,
  auth,
  rateLimit,
}: WeatherRouteDeps) {
  const limit = rateLimitGuard(rateLimit)
  const requireUser = async (request: Request) =>
    await requireAuthenticated(auth, request, USER_ROLES)
  const requireAdmin = async (request: Request) =>
    await requireAuthenticated(auth, request, ADMIN_ROLES)

  return new Elysia({ name: 'weather' })
    .model({ ...apiErrorModels, ...authModels, ...weatherModels })
    .get(
      '/weather',
      async ({ set, request, server, route }) => {
        await limit({ request, server, route }, RATE_LIMITS.public)

        const data = await weather.getWeatherData()

        if (!data) {
          set.status = 503
          return errorBody(503, 'Weather data is not available yet')
        }

        return data
      },
      {
        response: {
          200: 'WeatherDTO' as const,
          503: 'ApiErrorDto' as const,
          ...publicErrors(),
        },
      },
    )
    .get(
      '/weather/cities',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)
        await requireUser(ctx.request)

        return await weatherNotifications.searchCities(ctx.query.q)
      },
      {
        query: t.Object({ q: t.String() }),
        response: {
          200: t.Array(t.Ref('WeatherCityDTO')),
          ...standardErrors(),
        },
      },
    )
    .get(
      '/weather/notifications',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)

        return await weatherNotifications.getStatus((await requireUser(ctx.request)).id)
      },
      {
        response: {
          200: 'WeatherNotificationsStatusDTO' as const,
          ...standardErrors(),
        },
      },
    )
    .patch(
      '/weather/notifications',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)

        return await weatherNotifications.updateSettings(
          (await requireUser(ctx.request)).id,
          ctx.body as WeatherNotificationUpdate,
        )
      },
      {
        body: 'WeatherNotificationsUpdateDTO' as const,
        response: {
          200: 'WeatherNotificationsStatusDTO' as const,
          ...standardErrors(),
        },
      },
    )
    .post(
      '/weather/notifications/test',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.weatherTest)

        return await weatherNotifications.sendTestNow((await requireUser(ctx.request)).id)
      },
      {
        response: {
          200: 'WeatherNotificationsTestDTO' as const,
          ...standardErrors(),
        },
      },
    )
    .post(
      '/weather/notifications/preview',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        const admin = await requireAdmin(ctx.request)

        return await weatherNotifications.preview(
          admin.id,
          (ctx.body as WeatherPreviewInput | undefined) ?? {},
        )
      },
      {
        body: t.Optional(t.Ref('WeatherPreviewRequestDTO')),
        response: {
          200: 'WeatherPreviewResponseDTO' as const,
          ...standardErrors(),
        },
      },
    )
}

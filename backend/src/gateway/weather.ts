import { Elysia, t } from 'elysia'
import {
  ADMIN_ROLES,
  requireAuthenticated,
  USER_ROLES,
  type Authenticator,
} from '@backend/gateway/auth'
import { ApiErrorModel, publicErrors, standardErrors } from '@backend/gateway/errors'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { ServiceUnavailableError } from '@backend/utils/errors'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

const WEATHER_PREVIEW_FOCUS = {
  clothing: 'clothing',
  holiday: 'holiday',
  joke: 'joke',
} as const

const WeatherMainDTO = t.Object({
  temp: t.Number(),
  feels_like: t.Number(),
  humidity: t.Number(),
  pressure: t.Number(),
})

const WeatherConditionDTO = t.Object({
  main: t.String(),
  description: t.String(),
})

const WeatherWindDTO = t.Object({
  speed: t.Number(),
})

const WeatherCloudsDTO = t.Object({
  all: t.Number(),
})

const WeatherSysDTO = t.Object({
  sunrise: t.Number(),
  sunset: t.Number(),
})

const WeatherDTO = t.Object({
  main: WeatherMainDTO,
  weather: t.Array(WeatherConditionDTO),
  wind: WeatherWindDTO,
  visibility: t.Number(),
  clouds: WeatherCloudsDTO,
  sys: WeatherSysDTO,
  name: t.String(),
})

const WeatherCityDTO = t.Object({
  id: t.Number(),
  name: t.String(),
  region: t.Nullable(t.String()),
  country: t.Nullable(t.String()),
  latitude: t.Number(),
  longitude: t.Number(),
  timezone: t.String(),
  utcOffset: t.String(),
  population: t.Number(),
})

const WeatherNotificationsStatusDTO = t.Object({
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
})

const WeatherNotificationsUpdateDTO = t.Object({
  enabled: t.Optional(t.Boolean()),
  extended: t.Optional(t.Boolean()),
  cityId: t.Optional(t.Number()),
  sendTime: t.Optional(t.String()),
})

const WeatherNotificationsTestDTO = t.Object({
  ok: t.Boolean(),
})

const WeatherPreviewFocus = t.Enum(WEATHER_PREVIEW_FOCUS)

const WeatherPreviewRequestDTO = t.Object({
  city: t.Optional(t.String()),
  cityId: t.Optional(t.Number()),
  date: t.Optional(t.String()),
  focus: t.Optional(WeatherPreviewFocus),
  extended: t.Optional(t.Boolean()),
  send: t.Optional(t.Boolean()),
})

const WeatherPreviewResponseDTO = t.Object({
  city: t.String(),
  date: t.String(),
  focus: WeatherPreviewFocus,
  extended: t.Boolean(),
  text: t.String(),
  length: t.Number(),
  llmUsed: t.Boolean(),
  holidays: t.Array(t.String()),
  sent: t.Boolean(),
})

export const weatherModels = {
  WeatherMainDTO,
  WeatherConditionDTO,
  WeatherWindDTO,
  WeatherCloudsDTO,
  WeatherSysDTO,
  WeatherDTO,
  WeatherCityDTO,
  WeatherNotificationsStatusDTO,
  WeatherNotificationsUpdateDTO,
  WeatherNotificationsTestDTO,
  WeatherPreviewFocus,
  WeatherPreviewRequestDTO,
  WeatherPreviewResponseDTO,
}

export type WeatherResponse = typeof WeatherDTO.static
export type WeatherCity = typeof WeatherCityDTO.static
export type WeatherNotificationStatus = typeof WeatherNotificationsStatusDTO.static
export type WeatherNotificationUpdate = typeof WeatherNotificationsUpdateDTO.static
export type WeatherPreviewInput = typeof WeatherPreviewRequestDTO.static
export type WeatherPreviewResult = typeof WeatherPreviewResponseDTO.static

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
    .get(
      '/weather',
      async ({ request, server, route }) => {
        await limit({ request, server, route }, RATE_LIMITS.public)

        const data = await weather.getWeatherData()

        if (!data) {
          throw new ServiceUnavailableError('Weather data is not available yet')
        }

        return data
      },
      {
        response: {
          200: WeatherDTO,
          503: ApiErrorModel,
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
        query: t.Object({ q: t.String({ maxLength: 100 }) }),
        response: {
          200: t.Array(WeatherCityDTO),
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
          200: WeatherNotificationsStatusDTO,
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
          ctx.body,
        )
      },
      {
        body: WeatherNotificationsUpdateDTO,
        response: {
          200: WeatherNotificationsStatusDTO,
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
          200: WeatherNotificationsTestDTO,
          ...standardErrors(),
        },
      },
    )
    .post(
      '/weather/notifications/preview',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        const admin = await requireAdmin(ctx.request)

        return await weatherNotifications.preview(admin.id, ctx.body ?? {})
      },
      {
        body: t.Optional(WeatherPreviewRequestDTO),
        response: {
          200: WeatherPreviewResponseDTO,
          ...standardErrors(),
        },
      },
    )
}

import {
  formatUtcOffset,
  isValidTimeZone,
} from '@backend/modules/weather/weather-notification.schedule'
import { fetchJson, HttpRequestError } from '@backend/utils/http-client'
import { Logger } from '@backend/utils/logger'
import { isRecord } from '@backend/utils/type-guards'
import type {
  WeatherCity,
  WeatherDailyForecast,
  WeatherDaypartForecast,
} from '@backend/modules/weather/weather-notification.types'
import type { WeatherSnapshot } from '@backend/modules/weather/weather.types'

const GEOCODING_BASE_URL = 'https://geocoding-api.open-meteo.com/v1'
const FORECAST_BASE_URL = 'https://api.open-meteo.com/v1/forecast'
const REQUEST_TIMEOUT_MS = 10_000
const FORECAST_CACHE_TTL_MS = 45 * 60 * 1000
const CITY_CACHE_TTL_MS = 24 * 60 * 60 * 1000
const MAX_SEARCH_RESULTS = 5
const USER_AGENT = 'gmdb-weather-bot/1.0'

const WMO_DESCRIPTIONS: Record<number, string> = {
  0: 'ясно',
  1: 'преимущественно ясно',
  2: 'переменная облачность',
  3: 'пасмурно',
  45: 'туман',
  48: 'изморозь',
  51: 'слабая морось',
  53: 'морось',
  55: 'сильная морось',
  56: 'ледяная морось',
  57: 'сильная ледяная морось',
  61: 'небольшой дождь',
  63: 'дождь',
  65: 'сильный дождь',
  66: 'ледяной дождь',
  67: 'сильный ледяной дождь',
  71: 'небольшой снег',
  73: 'снег',
  75: 'сильный снег',
  77: 'снежная крупа',
  80: 'кратковременный дождь',
  81: 'ливень',
  82: 'сильный ливень',
  85: 'снегопад',
  86: 'сильный снегопад',
  95: 'гроза',
  96: 'гроза с градом',
  99: 'сильная гроза с градом',
}

export function describeWmoCode(code: number): string {
  return WMO_DESCRIPTIONS[code] ?? 'переменная погода'
}

export function mapWmoMain(code: number): string {
  if (code === 0) return 'Clear'
  if (code >= 1 && code <= 3) return 'Clouds'
  if (code === 45 || code === 48) return 'Fog'
  if (code >= 51 && code <= 57) return 'Drizzle'
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'Rain'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'Snow'
  if (code >= 95 && code <= 99) return 'Thunderstorm'
  return 'Clouds'
}

function findCurrentVisibility(
  hourly: Record<string, unknown> | null,
  currentTime: number,
): number {
  if (!hourly || !Array.isArray(hourly.time) || !Array.isArray(hourly.visibility)) {
    return 10_000
  }

  let bestIndex = -1
  let bestDiff = Number.POSITIVE_INFINITY
  for (let i = 0; i < hourly.time.length; i += 1) {
    const t = hourly.time[i]
    if (typeof t !== 'number') continue
    const diff = Math.abs(t - currentTime)
    if (diff < bestDiff) {
      bestDiff = diff
      bestIndex = i
    }
  }

  const value = bestIndex >= 0 ? hourly.visibility[bestIndex] : null
  return typeof value === 'number' && Number.isFinite(value) ? value : 10_000
}

function parseCurrentSnapshot(payload: unknown, cityName: string): WeatherSnapshot | null {
  if (!isRecord(payload) || !isRecord(payload.current) || !isRecord(payload.daily)) return null
  const current = payload.current
  const daily = payload.daily

  if (
    typeof current.temperature_2m !== 'number' ||
    typeof current.apparent_temperature !== 'number' ||
    typeof current.relative_humidity_2m !== 'number' ||
    typeof current.surface_pressure !== 'number' ||
    typeof current.wind_speed_10m !== 'number' ||
    typeof current.cloud_cover !== 'number' ||
    typeof current.weather_code !== 'number' ||
    typeof current.time !== 'number' ||
    !Array.isArray(daily.sunrise) ||
    !Array.isArray(daily.sunset) ||
    typeof daily.sunrise[0] !== 'number' ||
    typeof daily.sunset[0] !== 'number'
  ) {
    return null
  }

  const hourly = isRecord(payload.hourly) ? payload.hourly : null

  return {
    main: {
      temp: current.temperature_2m,
      feels_like: current.apparent_temperature,
      humidity: current.relative_humidity_2m,
      pressure: current.surface_pressure,
    },
    weather: [
      {
        main: mapWmoMain(current.weather_code),
        description: describeWmoCode(current.weather_code),
      },
    ],
    wind: {
      speed: current.wind_speed_10m,
    },
    visibility: findCurrentVisibility(hourly, current.time),
    clouds: {
      all: current.cloud_cover,
    },
    sys: {
      sunrise: daily.sunrise[0],
      sunset: daily.sunset[0],
    },
    name: cityName,
  }
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function formatRegion(admin1: unknown, country: unknown): string | null {
  const parts = [
    typeof admin1 === 'string' && admin1.trim() ? admin1.trim() : null,
    typeof country === 'string' && country.trim() ? country.trim() : null,
  ].filter((part): part is string => part !== null)
  const unique = [...new Set(parts)]
  return unique.length > 0 ? unique.join(', ') : null
}

function parseCity(raw: unknown): WeatherCity | null {
  if (!isRecord(raw)) return null
  if (
    typeof raw.id !== 'number' ||
    typeof raw.name !== 'string' ||
    typeof raw.latitude !== 'number' ||
    typeof raw.longitude !== 'number'
  ) {
    return null
  }
  const timezone =
    typeof raw.timezone === 'string' && isValidTimeZone(raw.timezone) ? raw.timezone : 'UTC'

  return {
    id: raw.id,
    name: raw.name.trim(),
    region: formatRegion(raw.admin1, raw.country),
    country: typeof raw.country === 'string' && raw.country.trim() ? raw.country.trim() : null,
    latitude: raw.latitude,
    longitude: raw.longitude,
    timezone,
    utcOffset: formatUtcOffset(timezone),
    population: typeof raw.population === 'number' ? raw.population : 0,
  }
}

function readNum(arr: unknown, index: number, fallback = 0): number {
  if (!Array.isArray(arr)) return fallback
  const value = arr[index]
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function extractDaypart(
  hourly: Record<string, unknown>,
  targetHour: string,
): WeatherDaypartForecast | null {
  const times = hourly.time
  if (!Array.isArray(times)) return null
  const idx = times.findIndex((t) => typeof t === 'string' && t.endsWith(`T${targetHour}:00`))
  if (idx < 0) return null

  return {
    temp: round1(readNum(hourly.temperature_2m, idx)),
    feelsLike: round1(readNum(hourly.apparent_temperature, idx)),
    precipitationProbability: Math.round(readNum(hourly.precipitation_probability, idx)),
    condition: describeWmoCode(readNum(hourly.weather_code, idx, -1)),
  }
}

function parseForecast(payload: unknown, fallbackTimezone: string): WeatherDailyForecast | null {
  if (!isRecord(payload) || !isRecord(payload.daily)) return null
  const daily = payload.daily
  const dates = daily.time
  if (!Array.isArray(dates) || typeof dates[0] !== 'string') return null

  const hourly = isRecord(payload.hourly) ? payload.hourly : null
  const timezone = typeof payload.timezone === 'string' ? payload.timezone : fallbackTimezone

  return {
    date: dates[0],
    timezone,
    tempMin: round1(readNum(daily.temperature_2m_min, 0)),
    tempMax: round1(readNum(daily.temperature_2m_max, 0)),
    feelsLikeMin: round1(readNum(daily.apparent_temperature_min, 0)),
    feelsLikeMax: round1(readNum(daily.apparent_temperature_max, 0)),
    condition: describeWmoCode(readNum(daily.weather_code, 0, -1)),
    precipitationProbability: Math.round(readNum(daily.precipitation_probability_max, 0)),
    rainMm: round1(readNum(daily.rain_sum, 0)),
    snowCm: round1(readNum(daily.snowfall_sum, 0)),
    windMaxMs: round1(readNum(daily.wind_speed_10m_max, 0)),
    windGustsMs: round1(readNum(daily.wind_gusts_10m_max, 0)),
    uvIndexMax: round1(readNum(daily.uv_index_max, 0)),
    morning: hourly ? extractDaypart(hourly, '09') : null,
    afternoon: hourly ? extractDaypart(hourly, '15') : null,
    evening: hourly ? extractDaypart(hourly, '21') : null,
  }
}

interface CacheEntry<T> {
  value: T
  expiresAt: number
}

const MAX_FORECAST_CACHE_ENTRIES = 500
const MAX_CITY_CACHE_ENTRIES = 1000

function setBoundedCache<K, V>(
  cache: Map<K, CacheEntry<V>>,
  key: K,
  entry: CacheEntry<V>,
  maxSize: number,
  now: number,
): void {
  if (cache.size >= maxSize) {
    for (const [k, existing] of cache) {
      if (existing.expiresAt <= now) cache.delete(k)
    }
    while (cache.size >= maxSize) {
      const oldest = cache.keys().next().value
      if (oldest === undefined) break
      cache.delete(oldest)
    }
  }
  cache.set(key, entry)
}

export class OpenMeteoService {
  private readonly logger = new Logger(OpenMeteoService.name)
  private readonly fetchImpl: typeof fetch | undefined
  private readonly forecastCache = new Map<string, CacheEntry<WeatherDailyForecast>>()
  private readonly cityCache = new Map<number, CacheEntry<WeatherCity>>()

  constructor(options?: { fetch?: typeof fetch }) {
    this.fetchImpl = options?.fetch
  }

  async searchCities(query: string): Promise<WeatherCity[]> {
    const trimmed = query.trim()
    if (trimmed.length < 2) return []

    const url = new URL(`${GEOCODING_BASE_URL}/search`)
    url.searchParams.set('name', trimmed)
    url.searchParams.set('count', String(MAX_SEARCH_RESULTS))
    url.searchParams.set('language', 'ru')
    url.searchParams.set('format', 'json')

    try {
      const data = await fetchJson(url, {
        headers: { 'User-Agent': USER_AGENT },
        timeoutMs: REQUEST_TIMEOUT_MS,
        fetchImpl: this.fetchImpl,
      })
      if (!isRecord(data) || !Array.isArray(data.results)) return []

      const cities: WeatherCity[] = []
      const now = Date.now()
      for (const item of data.results) {
        const city = parseCity(item)
        if (!city) continue
        cities.push(city)
        setBoundedCache(
          this.cityCache,
          city.id,
          { value: city, expiresAt: now + CITY_CACHE_TTL_MS },
          MAX_CITY_CACHE_ENTRIES,
          now,
        )
      }
      return cities
    } catch (error) {
      if (error instanceof HttpRequestError && error.status !== null && !error.isInvalidJson) {
        this.logger.warn(`Open-Meteo geocoding search failed (${error.status})`)
      } else {
        this.logger.warn(`Open-Meteo geocoding search error: ${String(error)}`)
      }
      return []
    }
  }

  async getCityById(cityId: number): Promise<WeatherCity | null> {
    if (!Number.isInteger(cityId) || cityId <= 0) return null

    const cached = this.cityCache.get(cityId)
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.value, utcOffset: formatUtcOffset(cached.value.timezone) }
    }

    const url = new URL(`${GEOCODING_BASE_URL}/get`)
    url.searchParams.set('id', String(cityId))
    url.searchParams.set('language', 'ru')

    try {
      const data = await fetchJson(url, {
        headers: { 'User-Agent': USER_AGENT },
        timeoutMs: REQUEST_TIMEOUT_MS,
        fetchImpl: this.fetchImpl,
      })
      const city = parseCity(data)
      if (!city) return null

      const now = Date.now()
      setBoundedCache(
        this.cityCache,
        city.id,
        { value: city, expiresAt: now + CITY_CACHE_TTL_MS },
        MAX_CITY_CACHE_ENTRIES,
        now,
      )
      return city
    } catch (error) {
      if (error instanceof HttpRequestError && error.status !== null && !error.isInvalidJson) {
        this.logger.warn(`Open-Meteo geocoding get(${cityId}) failed (${error.status})`)
      } else {
        this.logger.warn(`Open-Meteo geocoding get(${cityId}) error: ${String(error)}`)
      }
      return null
    }
  }

  async getDailyForecast(
    latitude: number,
    longitude: number,
    timezone: string,
    localDate?: string,
  ): Promise<WeatherDailyForecast | null> {
    const cacheKey = `${latitude.toFixed(2)}:${longitude.toFixed(2)}:${timezone}:${localDate ?? 'today'}`
    const cached = this.forecastCache.get(cacheKey)
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value
    }

    const url = new URL(FORECAST_BASE_URL)
    url.searchParams.set('latitude', String(latitude))
    url.searchParams.set('longitude', String(longitude))
    url.searchParams.set('timezone', timezone)
    url.searchParams.set('wind_speed_unit', 'ms')
    url.searchParams.set(
      'daily',
      [
        'weather_code',
        'temperature_2m_max',
        'temperature_2m_min',
        'apparent_temperature_max',
        'apparent_temperature_min',
        'rain_sum',
        'snowfall_sum',
        'precipitation_probability_max',
        'wind_speed_10m_max',
        'wind_gusts_10m_max',
        'uv_index_max',
      ].join(','),
    )
    url.searchParams.set(
      'hourly',
      ['temperature_2m', 'apparent_temperature', 'precipitation_probability', 'weather_code'].join(
        ',',
      ),
    )
    if (localDate) {
      url.searchParams.set('start_date', localDate)
      url.searchParams.set('end_date', localDate)
    } else {
      url.searchParams.set('forecast_days', '1')
    }

    try {
      const data = await fetchJson(url, {
        headers: { 'User-Agent': USER_AGENT },
        timeoutMs: REQUEST_TIMEOUT_MS,
        fetchImpl: this.fetchImpl,
      })
      const forecast = parseForecast(data, timezone)
      if (!forecast) {
        this.logger.warn('Open-Meteo returned an unexpected forecast format')
        return null
      }

      const now = Date.now()
      setBoundedCache(
        this.forecastCache,
        cacheKey,
        {
          value: forecast,
          expiresAt: now + FORECAST_CACHE_TTL_MS,
        },
        MAX_FORECAST_CACHE_ENTRIES,
        now,
      )
      return forecast
    } catch (error) {
      if (error instanceof HttpRequestError && error.status !== null && !error.isInvalidJson) {
        this.logger.warn(`Open-Meteo forecast failed (${error.status})`)
      } else {
        this.logger.warn(`Open-Meteo forecast error: ${String(error)}`)
      }
      return null
    }
  }

  async getCurrentSnapshot(
    latitude: number,
    longitude: number,
    cityName: string,
  ): Promise<WeatherSnapshot | null> {
    const url = new URL(FORECAST_BASE_URL)
    url.searchParams.set('latitude', String(latitude))
    url.searchParams.set('longitude', String(longitude))
    url.searchParams.set(
      'current',
      [
        'temperature_2m',
        'apparent_temperature',
        'relative_humidity_2m',
        'surface_pressure',
        'wind_speed_10m',
        'cloud_cover',
        'weather_code',
      ].join(','),
    )
    url.searchParams.set('hourly', 'visibility')
    url.searchParams.set('daily', 'sunrise,sunset')
    url.searchParams.set('forecast_days', '1')
    url.searchParams.set('wind_speed_unit', 'ms')
    url.searchParams.set('timeformat', 'unixtime')
    url.searchParams.set('timezone', 'auto')

    let data: unknown
    try {
      data = await fetchJson(url, {
        headers: { 'User-Agent': USER_AGENT },
        timeoutMs: REQUEST_TIMEOUT_MS,
        fetchImpl: this.fetchImpl,
      })
    } catch (error) {
      if (error instanceof HttpRequestError && error.status !== null && !error.isInvalidJson) {
        throw new Error(`Open-Meteo current weather request failed (${error.status})`, {
          cause: error,
        })
      }
      throw error
    }

    const snapshot = parseCurrentSnapshot(data, cityName)
    if (!snapshot) {
      throw new Error('Unexpected Open-Meteo current weather response')
    }
    return snapshot
  }
}

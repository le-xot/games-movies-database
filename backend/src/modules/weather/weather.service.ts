import { env } from '@backend/utils/enviroments'
import { Logger } from '@backend/utils/logger'
import { isRecord } from '@backend/utils/type-guards'
import type { WeatherSnapshot } from '@backend/modules/weather/entities/weather.entity'

function isWeatherData(value: unknown): value is WeatherSnapshot {
  if (!isRecord(value)) return false
  const main = value.main
  const wind = value.wind
  const clouds = value.clouds
  const sys = value.sys
  const weather = value.weather
  const condition = Array.isArray(weather) && isRecord(weather[0]) ? weather[0] : null

  return (
    typeof value.name === 'string' &&
    typeof value.visibility === 'number' &&
    isRecord(main) &&
    typeof main.temp === 'number' &&
    typeof main.feels_like === 'number' &&
    typeof main.humidity === 'number' &&
    typeof main.pressure === 'number' &&
    condition !== null &&
    typeof condition.main === 'string' &&
    typeof condition.description === 'string' &&
    isRecord(wind) &&
    typeof wind.speed === 'number' &&
    isRecord(clouds) &&
    typeof clouds.all === 'number' &&
    isRecord(sys) &&
    typeof sys.sunrise === 'number' &&
    typeof sys.sunset === 'number'
  )
}

export class WeatherService {
  private readonly logger = new Logger(WeatherService.name)
  private cachedData: WeatherSnapshot | null = null
  private lastFetch: number = 0
  private timer: ReturnType<typeof setInterval> | null = null
  private readonly CACHE_DURATION = 5 * 60 * 1000

  async onModuleInit() {
    await this.fetchWeatherData()
    this.timer = setInterval(() => {
      void this.fetchWeatherData()
    }, this.CACHE_DURATION)
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  private async fetchWeatherData(): Promise<void> {
    try {
      const response = await fetch(
        `https://api.openweathermap.org/data/2.5/weather?lat=${env.WEATHER_LAT}&lon=${env.WEATHER_LON}&appid=${env.WEATHER_API_KEY}&units=metric&lang=ru`,
      )

      if (!response.ok) {
        throw new Error(`Weather API request failed (${response.status})`)
      }

      const data: unknown = await response.json()
      if (!isWeatherData(data)) {
        throw new Error('Unexpected weather API response')
      }
      this.cachedData = data
      this.lastFetch = Date.now()
    } catch (error) {
      this.logger.error('Failed to fetch weather data:', error)
    }
  }

  async getWeatherData(): Promise<WeatherSnapshot | null> {
    if (Date.now() - this.lastFetch >= this.CACHE_DURATION) {
      await this.fetchWeatherData()
    }
    return this.cachedData
  }
}

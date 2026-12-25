import { Singleflight } from '@backend/utils/http-client'
import { Logger } from '@backend/utils/logger'
import type { OpenMeteoService } from '@backend/modules/weather/open-meteo.service'
import type { WeatherSnapshot } from '@backend/modules/weather/weather.types'

export interface WeatherWidgetConfig {
  lat: string | undefined
  lon: string | undefined
  city: string
}

function parseCoordinate(raw: string | undefined): number | null {
  if (!raw) return null
  const value = Number(raw.trim())
  return Number.isFinite(value) ? value : null
}

export class WeatherService {
  private readonly logger = new Logger(WeatherService.name)
  private cachedData: WeatherSnapshot | null = null
  private lastFetch = 0
  private readonly CACHE_DURATION = 5 * 60 * 1000
  private readonly refreshFlight = new Singleflight<'weather', void>()
  private readonly latitude: number | null
  private readonly longitude: number | null
  private readonly city: string

  constructor(
    private readonly openMeteo: OpenMeteoService,
    config: WeatherWidgetConfig,
  ) {
    this.latitude = parseCoordinate(config.lat)
    this.longitude = parseCoordinate(config.lon)
    this.city = config.city.trim() || 'Уфа'
  }

  refresh(): Promise<void> {
    if (this.latitude === null || this.longitude === null) return Promise.resolve()
    const latitude = this.latitude
    const longitude = this.longitude

    return this.refreshFlight.run('weather', async () => {
      try {
        const snapshot = await this.openMeteo.getCurrentSnapshot(latitude, longitude, this.city)
        if (!snapshot) return
        this.cachedData = snapshot
        this.lastFetch = Date.now()
      } catch (error) {
        this.logger.error('Failed to fetch weather data:', error)
      }
    })
  }

  async getWeatherData(): Promise<WeatherSnapshot | null> {
    if (Date.now() - this.lastFetch >= this.CACHE_DURATION) {
      await this.refresh()
    }
    return this.cachedData
  }
}

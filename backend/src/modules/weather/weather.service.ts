import { Logger } from '@backend/utils/logger'
import type { WeatherSnapshot } from '@backend/modules/weather/entities/weather.entity'
import type { OpenMeteoService } from '@backend/modules/weather/open-meteo.service'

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

  async refresh(): Promise<void> {
    if (this.latitude === null || this.longitude === null) return

    try {
      const snapshot = await this.openMeteo.getCurrentSnapshot(
        this.latitude,
        this.longitude,
        this.city,
      )
      if (!snapshot) return
      this.cachedData = snapshot
      this.lastFetch = Date.now()
    } catch (error) {
      this.logger.error('Failed to fetch weather data:', error)
    }
  }

  async getWeatherData(): Promise<WeatherSnapshot | null> {
    if (Date.now() - this.lastFetch >= this.CACHE_DURATION) {
      await this.refresh()
    }
    return this.cachedData
  }
}

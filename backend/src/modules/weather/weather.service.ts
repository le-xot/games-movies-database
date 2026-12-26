import { HttpRequestError, Singleflight } from '@backend/utils/http-client'
import { Logger } from '@backend/utils/logger'
import type { OpenMeteoService } from '@backend/modules/weather/open-meteo.service'
import type { WeatherSnapshot } from '@backend/modules/weather/weather.types'

const DEFAULT_RETRY_DELAY_MS = 1_500
const MAX_STALE_FALLBACK_MS = 30 * 60 * 1000

type RefreshOutcome = { ok: true } | { ok: false; hardFailure: boolean; error: unknown }

export interface WeatherWidgetConfig {
  lat: string | undefined
  lon: string | undefined
  city: string
  retryDelayMs?: number | undefined
}

function parseCoordinate(raw: string | undefined): number | null {
  if (!raw) return null
  const value = Number(raw.trim())
  return Number.isFinite(value) ? value : null
}

function unwrapHttpRequestError(error: unknown): HttpRequestError | null {
  if (error instanceof HttpRequestError) return error
  if (error instanceof Error && error.cause instanceof HttpRequestError) {
    return error.cause
  }
  return null
}

export function isTransientWeatherError(error: unknown): boolean {
  const httpError = unwrapHttpRequestError(error)
  if (!httpError) return false
  if (httpError.isNetworkError && !httpError.isInvalidJson) return true
  if (httpError.isInvalidJson) return false
  return httpError.status === 429 || (httpError.status !== null && httpError.status >= 500)
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export class WeatherService {
  private readonly logger = new Logger(WeatherService.name)
  private cachedData: WeatherSnapshot | null = null
  private lastFetch = 0
  private readonly CACHE_DURATION = 5 * 60 * 1000
  private readonly refreshFlight = new Singleflight<'weather', RefreshOutcome>()
  private readonly latitude: number | null
  private readonly longitude: number | null
  private readonly city: string
  private readonly retryDelayMs: number

  constructor(
    private readonly openMeteo: OpenMeteoService,
    config: WeatherWidgetConfig,
  ) {
    this.latitude = parseCoordinate(config.lat)
    this.longitude = parseCoordinate(config.lon)
    this.city = config.city.trim() || 'Уфа'
    this.retryDelayMs = config.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS
  }

  private async fetchSnapshotWithRetry(
    latitude: number,
    longitude: number,
  ): Promise<WeatherSnapshot | null> {
    try {
      return await this.openMeteo.getCurrentSnapshot(latitude, longitude, this.city)
    } catch (error) {
      if (!isTransientWeatherError(error)) throw error
      if (this.retryDelayMs > 0) {
        await delay(this.retryDelayMs)
      }
      return await this.openMeteo.getCurrentSnapshot(latitude, longitude, this.city)
    }
  }

  private executeRefresh(): Promise<RefreshOutcome> {
    if (this.latitude === null || this.longitude === null) {
      return Promise.resolve({ ok: true })
    }
    const latitude = this.latitude
    const longitude = this.longitude

    return this.refreshFlight.run('weather', async (): Promise<RefreshOutcome> => {
      try {
        const snapshot = await this.fetchSnapshotWithRetry(latitude, longitude)
        if (!snapshot) return { ok: true }
        this.cachedData = snapshot
        this.lastFetch = Date.now()
        return { ok: true }
      } catch (error) {
        if (
          isTransientWeatherError(error) &&
          this.cachedData !== null &&
          Date.now() - this.lastFetch < MAX_STALE_FALLBACK_MS
        ) {
          this.logger.warn('Failed to refresh weather data; serving cached snapshot:', error)
          return { ok: false, hardFailure: false, error }
        }
        return { ok: false, hardFailure: true, error }
      }
    })
  }

  async runScheduledRefresh(): Promise<void> {
    const outcome = await this.executeRefresh()
    if (!outcome.ok && outcome.hardFailure) {
      throw outcome.error
    }
  }

  async refresh(): Promise<void> {
    const outcome = await this.executeRefresh()
    if (!outcome.ok && outcome.hardFailure) {
      this.logger.error('Failed to fetch weather data:', outcome.error)
    }
  }

  async getWeatherData(): Promise<WeatherSnapshot | null> {
    if (Date.now() - this.lastFetch >= this.CACHE_DURATION) {
      await this.refresh()
    }
    return this.cachedData
  }
}

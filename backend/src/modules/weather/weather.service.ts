import { HttpRequestError, Singleflight } from '@backend/utils/http-client'
import { Logger } from '@backend/utils/logger'
import type { OpenMeteoService } from '@backend/modules/weather/open-meteo.service'
import type { WeatherSnapshot } from '@backend/modules/weather/weather.types'

const DEFAULT_RETRY_DELAY_MS = 1_500
const DEFAULT_FAILURE_COOLDOWN_MS = 60_000
const MAX_STALE_FALLBACK_MS = 30 * 60 * 1000

interface RefreshFlightMeta {
  scheduledJoined: boolean
  reported: boolean
}

type RefreshOutcome =
  | { ok: true }
  | { ok: false; hardFailure: boolean; error: unknown; meta: RefreshFlightMeta }

export interface WeatherWidgetConfig {
  lat: string | undefined
  lon: string | undefined
  city: string
  retryDelayMs?: number | undefined
  failureCooldownMs?: number | undefined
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
  private lastFailureAt = 0
  private readonly CACHE_DURATION = 5 * 60 * 1000
  private readonly refreshFlight = new Singleflight<'weather', RefreshOutcome>()
  private readonly flightMetas = new WeakMap<Promise<RefreshOutcome>, RefreshFlightMeta>()
  private readonly latitude: number | null
  private readonly longitude: number | null
  private readonly city: string
  private readonly retryDelayMs: number
  private readonly failureCooldownMs: number

  constructor(
    private readonly openMeteo: OpenMeteoService,
    config: WeatherWidgetConfig,
  ) {
    this.latitude = parseCoordinate(config.lat)
    this.longitude = parseCoordinate(config.lon)
    this.city = config.city.trim() || 'Уфа'
    this.retryDelayMs = config.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS
    this.failureCooldownMs = config.failureCooldownMs ?? DEFAULT_FAILURE_COOLDOWN_MS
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

  private executeRefresh(isScheduled: boolean): Promise<RefreshOutcome> {
    if (this.latitude === null || this.longitude === null) {
      return Promise.resolve({ ok: true })
    }
    const latitude = this.latitude
    const longitude = this.longitude
    const candidateMeta: RefreshFlightMeta = {
      scheduledJoined: isScheduled,
      reported: false,
    }

    const promise = this.refreshFlight.run('weather', async (): Promise<RefreshOutcome> => {
      try {
        const snapshot = await this.fetchSnapshotWithRetry(latitude, longitude)
        this.lastFailureAt = 0
        if (!snapshot) return { ok: true }
        this.cachedData = snapshot
        this.lastFetch = Date.now()
        return { ok: true }
      } catch (error) {
        this.lastFailureAt = Date.now()
        if (
          isTransientWeatherError(error) &&
          this.cachedData !== null &&
          Date.now() - this.lastFetch < MAX_STALE_FALLBACK_MS
        ) {
          this.logger.warn('Failed to refresh weather data; serving cached snapshot:', error)
          return { ok: false, hardFailure: false, error, meta: candidateMeta }
        }
        return { ok: false, hardFailure: true, error, meta: candidateMeta }
      }
    })

    let meta = this.flightMetas.get(promise)
    if (!meta) {
      meta = candidateMeta
      this.flightMetas.set(promise, meta)
    }
    if (isScheduled) {
      meta.scheduledJoined = true
    }

    return promise
  }

  async refresh(): Promise<void> {
    const outcome = await this.executeRefresh(true)
    if (!outcome.ok && outcome.hardFailure) {
      throw outcome.error
    }
  }

  async getWeatherData(): Promise<WeatherSnapshot | null> {
    const now = Date.now()
    if (
      now - this.lastFetch >= this.CACHE_DURATION &&
      (this.lastFailureAt === 0 || now - this.lastFailureAt >= this.failureCooldownMs)
    ) {
      const outcome = await this.executeRefresh(false)
      if (
        !outcome.ok &&
        outcome.hardFailure &&
        !outcome.meta.scheduledJoined &&
        !outcome.meta.reported
      ) {
        outcome.meta.reported = true
        this.logger.error('Failed to fetch weather data:', outcome.error)
      }
    }
    return this.cachedData
  }
}

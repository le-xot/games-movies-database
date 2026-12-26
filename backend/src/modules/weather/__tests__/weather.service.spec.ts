import { afterEach, beforeEach, describe, expect, it, jest, mock, spyOn } from 'bun:test'
import { HttpRequestError } from '@backend/utils/http-client'
import { Logger } from '@backend/utils/logger'
import { isTransientWeatherError, WeatherService } from '../weather.service'
import type { WeatherSnapshot } from '../weather.types'
import type { OpenMeteoService } from '@backend/modules/weather/open-meteo.service'

const validWeather: WeatherSnapshot = {
  main: {
    temp: 18,
    feels_like: 17,
    humidity: 60,
    pressure: 1012,
  },
  weather: [{ main: 'Clear', description: 'ясно' }],
  wind: { speed: 3.5 },
  visibility: 10_000,
  clouds: { all: 0 },
  sys: { sunrise: 1_700_000_000, sunset: 1_700_040_000 },
  name: 'Уфа',
}

function makeWrappedHttpError(status: number): Error {
  const cause = new HttpRequestError(
    `HTTP request failed with status ${status}`,
    status,
    '',
    false,
    false,
  )
  return new Error(`Open-Meteo current weather request failed (${status})`, { cause })
}

function makeNetworkTimeoutError(): HttpRequestError {
  return new HttpRequestError('The operation timed out.', null, '', true, false)
}

function createService(
  getCurrentSnapshot: ReturnType<typeof mock>,
  overrides?: {
    lat?: string | undefined
    lon?: string | undefined
    retryDelayMs?: number | undefined
    failureCooldownMs?: number | undefined
  },
): WeatherService {
  const openMeteo = { getCurrentSnapshot } as unknown as OpenMeteoService
  return new WeatherService(openMeteo, {
    lat: overrides && 'lat' in overrides ? overrides.lat : '54.7783',
    lon: overrides && 'lon' in overrides ? overrides.lon : '56.0735',
    city: 'Уфа',
    retryDelayMs: overrides && 'retryDelayMs' in overrides ? overrides.retryDelayMs : 0,
    ...(overrides && 'failureCooldownMs' in overrides
      ? { failureCooldownMs: overrides.failureCooldownMs }
      : {}),
  })
}

describe('isTransientWeatherError', () => {
  it('classifies network, 429, and 5xx errors as transient and 4xx/invalid JSON/other as non-transient', () => {
    expect(isTransientWeatherError(makeNetworkTimeoutError())).toBe(true)
    expect(isTransientWeatherError(makeWrappedHttpError(429))).toBe(true)
    expect(isTransientWeatherError(makeWrappedHttpError(500))).toBe(true)
    expect(isTransientWeatherError(makeWrappedHttpError(503))).toBe(true)
    expect(isTransientWeatherError(new HttpRequestError('HTTP 502', 502, '', false, false))).toBe(
      true,
    )

    expect(isTransientWeatherError(makeWrappedHttpError(400))).toBe(false)
    expect(isTransientWeatherError(makeWrappedHttpError(404))).toBe(false)
    expect(
      isTransientWeatherError(new HttpRequestError('Invalid JSON', 200, '', false, true)),
    ).toBe(false)
    expect(
      isTransientWeatherError(new Error('Unexpected Open-Meteo current weather response')),
    ).toBe(false)
    expect(isTransientWeatherError('boom')).toBe(false)
  })
})

describe('WeatherService', () => {
  let logSpy: ReturnType<typeof spyOn>
  let warnSpy: ReturnType<typeof spyOn>
  let errorSpy: ReturnType<typeof spyOn>
  let nowSpy: { mockRestore(): void } | null = null

  beforeEach(() => {
    logSpy = spyOn(Logger.prototype, 'log').mockImplementation(() => {})
    warnSpy = spyOn(Logger.prototype, 'warn').mockImplementation(() => {})
    errorSpy = spyOn(Logger.prototype, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    nowSpy?.mockRestore()
    nowSpy = null
    logSpy.mockRestore()
    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('caches Open-Meteo current snapshot without warnings or errors on first try', async () => {
    const getCurrentSnapshot = mock(async () => validWeather)
    const service = createService(getCurrentSnapshot)

    await service.refresh()

    expect(await service.getWeatherData()).toEqual(validWeather)
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(1)
    expect(getCurrentSnapshot).toHaveBeenCalledWith(54.7783, 56.0735, 'Уфа')
    expect(logSpy).not.toHaveBeenCalled()
    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('skips fetching when coordinates are not configured', async () => {
    const getCurrentSnapshot = mock(async () => validWeather)
    const service = createService(getCurrentSnapshot, { lat: undefined, lon: undefined })

    await service.refresh()

    expect(await service.getWeatherData()).toBeNull()
    expect(getCurrentSnapshot).not.toHaveBeenCalled()
    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('retries once on transient 503 and succeeds on the second attempt without logging', async () => {
    let calls = 0
    const getCurrentSnapshot = mock(async () => {
      calls += 1
      if (calls === 1) throw makeWrappedHttpError(503)
      return validWeather
    })
    const service = createService(getCurrentSnapshot)

    await service.refresh()

    expect(await service.getWeatherData()).toEqual(validWeather)
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(2)
    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('waits the default 1500ms retry backoff before the second attempt', async () => {
    jest.useFakeTimers()
    try {
      let calls = 0
      const getCurrentSnapshot = mock(async () => {
        calls += 1
        if (calls === 1) throw makeWrappedHttpError(503)
        return validWeather
      })
      const service = createService(getCurrentSnapshot, { retryDelayMs: undefined })

      const pending = service.refresh()
      await jest.advanceTimersByTimeAsync(0)
      expect(getCurrentSnapshot).toHaveBeenCalledTimes(1)

      await jest.advanceTimersByTimeAsync(1_499)
      expect(getCurrentSnapshot).toHaveBeenCalledTimes(1)

      await jest.advanceTimersByTimeAsync(1)
      await pending

      expect(getCurrentSnapshot).toHaveBeenCalledTimes(2)
      expect(await service.getWeatherData()).toEqual(validWeather)
      expect(warnSpy).not.toHaveBeenCalled()
      expect(errorSpy).not.toHaveBeenCalled()
    } finally {
      jest.useRealTimers()
    }
  })

  it('retries once on network timeout HttpRequestError and succeeds on the second attempt', async () => {
    let calls = 0
    const getCurrentSnapshot = mock(async () => {
      calls += 1
      if (calls === 1) throw makeNetworkTimeoutError()
      return validWeather
    })
    const service = createService(getCurrentSnapshot)

    await service.refresh()

    expect(await service.getWeatherData()).toEqual(validWeather)
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(2)
    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('warns once and serves fresh cached snapshot when transient 503 fails both attempts', async () => {
    let currentTime = 1_700_000_000_000
    nowSpy = spyOn(Date, 'now').mockImplementation(() => currentTime)

    let shouldFail = false
    const getCurrentSnapshot = mock(async () => {
      if (shouldFail) throw makeWrappedHttpError(503)
      return validWeather
    })
    const service = createService(getCurrentSnapshot)

    await service.refresh()
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(1)

    shouldFail = true
    currentTime += 60 * 1000
    await service.refresh()

    expect(getCurrentSnapshot).toHaveBeenCalledTimes(3)
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(warnSpy.mock.calls[0]?.[0]).toBe(
      'Failed to refresh weather data; serving cached snapshot:',
    )
    expect(errorSpy).not.toHaveBeenCalled()
    expect(await service.getWeatherData()).toEqual(validWeather)

    currentTime += 5 * 60 * 1000
    expect(await service.getWeatherData()).toEqual(validWeather)
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(5)
    expect(warnSpy).toHaveBeenCalledTimes(2)
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('treats transient 503 failing both attempts on cold start as a hard failure', async () => {
    let currentTime = 1_700_000_000_000
    nowSpy = spyOn(Date, 'now').mockImplementation(() => currentTime)

    const getCurrentSnapshot = mock(async () => {
      throw makeWrappedHttpError(503)
    })
    const service = createService(getCurrentSnapshot)

    await expect(service.refresh()).rejects.toThrow(
      'Open-Meteo current weather request failed (503)',
    )
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(2)
    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()

    currentTime += 60 * 1000
    expect(await service.getWeatherData()).toBeNull()
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(4)
    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalledTimes(1)
    expect(errorSpy.mock.calls[0]?.[0]).toBe('Failed to fetch weather data:')
    expect(String(errorSpy.mock.calls[0]?.[1])).toContain('503')
  })

  it('treats transient 503 failing both attempts with stale cache (>= 30m) as a hard failure', async () => {
    let currentTime = 1_700_000_000_000
    nowSpy = spyOn(Date, 'now').mockImplementation(() => currentTime)

    let shouldFail = false
    const getCurrentSnapshot = mock(async () => {
      if (shouldFail) throw makeWrappedHttpError(503)
      return validWeather
    })
    const service = createService(getCurrentSnapshot)

    await service.refresh()
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(1)

    shouldFail = true
    currentTime += 30 * 60 * 1000

    await expect(service.refresh()).rejects.toThrow(
      'Open-Meteo current weather request failed (503)',
    )
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(3)
    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()

    currentTime += 60 * 1000
    expect(await service.getWeatherData()).toEqual(validWeather)
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(5)
    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalledTimes(1)
    expect(errorSpy.mock.calls[0]?.[0]).toBe('Failed to fetch weather data:')
  })

  it('does not retry on non-transient 400 HttpRequestError and treats it as a hard failure', async () => {
    let currentTime = 1_700_000_000_000
    nowSpy = spyOn(Date, 'now').mockImplementation(() => currentTime)

    const getCurrentSnapshot = mock(async () => {
      throw makeWrappedHttpError(400)
    })
    const service = createService(getCurrentSnapshot)

    await expect(service.refresh()).rejects.toThrow(
      'Open-Meteo current weather request failed (400)',
    )
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(1)
    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()

    currentTime += 60 * 1000
    expect(await service.getWeatherData()).toBeNull()
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(2)
    expect(errorSpy).toHaveBeenCalledTimes(1)
  })

  it('does not retry on invalid payload Error even when fresh cachedData exists', async () => {
    let currentTime = 1_700_000_000_000
    nowSpy = spyOn(Date, 'now').mockImplementation(() => currentTime)

    let shouldFail = false
    const getCurrentSnapshot = mock(async () => {
      if (shouldFail) throw new Error('Unexpected Open-Meteo current weather response')
      return validWeather
    })
    const service = createService(getCurrentSnapshot)

    await service.refresh()
    shouldFail = true
    currentTime += 6 * 60 * 1000

    await expect(service.refresh()).rejects.toThrow(
      'Unexpected Open-Meteo current weather response',
    )
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(2)
    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('deduplicates concurrent getWeatherData and refresh via Singleflight', async () => {
    const { promise: gate, resolve } = Promise.withResolvers<WeatherSnapshot>()
    const getCurrentSnapshot = mock(() => gate)
    const service = createService(getCurrentSnapshot)

    const scheduled = service.refresh()
    const reader = service.getWeatherData()
    resolve(validWeather)
    const [, data] = await Promise.all([scheduled, reader])

    expect(getCurrentSnapshot).toHaveBeenCalledTimes(1)
    expect(data).toEqual(validWeather)
    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('logs hard failure once across concurrent getWeatherData calls', async () => {
    const { promise: gate, reject } = Promise.withResolvers<WeatherSnapshot>()
    const getCurrentSnapshot = mock(() => gate)
    const service = createService(getCurrentSnapshot)

    const first = service.getWeatherData()
    const second = service.getWeatherData()
    reject(makeWrappedHttpError(400))

    const results = await Promise.all([first, second])

    expect(getCurrentSnapshot).toHaveBeenCalledTimes(1)
    expect(results).toEqual([null, null])
    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalledTimes(1)
  })

  it('does not log error when refresh starts first and getWeatherData joins a hard failure', async () => {
    const { promise: gate, reject } = Promise.withResolvers<WeatherSnapshot>()
    const getCurrentSnapshot = mock(() => gate)
    const service = createService(getCurrentSnapshot)

    const scheduled = service.refresh()
    const reader = service.getWeatherData()
    reject(makeWrappedHttpError(400))

    const [scheduledResult, readerResult] = await Promise.allSettled([scheduled, reader])

    expect(getCurrentSnapshot).toHaveBeenCalledTimes(1)
    expect(scheduledResult.status).toBe('rejected')
    expect(readerResult).toEqual({ status: 'fulfilled', value: null })
    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('does not log error when getWeatherData starts first and refresh joins a hard failure', async () => {
    const { promise: gate, reject } = Promise.withResolvers<WeatherSnapshot>()
    const getCurrentSnapshot = mock(() => gate)
    const service = createService(getCurrentSnapshot)

    const reader = service.getWeatherData()
    await Promise.resolve()
    const scheduled = service.refresh()
    reject(makeWrappedHttpError(400))

    const [readerResult, scheduledResult] = await Promise.allSettled([reader, scheduled])

    expect(getCurrentSnapshot).toHaveBeenCalledTimes(1)
    expect(readerResult).toEqual({ status: 'fulfilled', value: null })
    expect(scheduledResult.status).toBe('rejected')
    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('resolves both refresh and getWeatherData with a single warning on concurrent soft failure', async () => {
    let currentTime = 1_700_000_000_000
    nowSpy = spyOn(Date, 'now').mockImplementation(() => currentTime)

    let calls = 0
    const { promise: gate, reject } = Promise.withResolvers<WeatherSnapshot>()
    const getCurrentSnapshot = mock(() => {
      calls += 1
      if (calls === 1) return Promise.resolve(validWeather)
      if (calls === 2) return gate
      return Promise.reject(makeWrappedHttpError(503))
    })
    const service = createService(getCurrentSnapshot)

    await service.refresh()
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(1)

    currentTime += 5 * 60 * 1000
    const scheduled = service.refresh()
    const reader = service.getWeatherData()
    reject(makeWrappedHttpError(503))

    const [, data] = await Promise.all([scheduled, reader])

    expect(getCurrentSnapshot).toHaveBeenCalledTimes(3)
    expect(data).toEqual(validWeather)
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('applies 60s failure cooldown to getWeatherData while allowing refresh to probe immediately', async () => {
    let currentTime = 1_700_000_000_000
    nowSpy = spyOn(Date, 'now').mockImplementation(() => currentTime)

    let shouldFail = true
    const getCurrentSnapshot = mock(async () => {
      if (shouldFail) throw makeWrappedHttpError(400)
      return validWeather
    })
    const service = createService(getCurrentSnapshot)

    expect(await service.getWeatherData()).toBeNull()
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(1)
    expect(errorSpy).toHaveBeenCalledTimes(1)

    currentTime += 59_999
    expect(await service.getWeatherData()).toBeNull()
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(1)
    expect(errorSpy).toHaveBeenCalledTimes(1)

    await expect(service.refresh()).rejects.toThrow(
      'Open-Meteo current weather request failed (400)',
    )
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(2)
    expect(errorSpy).toHaveBeenCalledTimes(1)

    currentTime += 59_999
    expect(await service.getWeatherData()).toBeNull()
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(2)

    shouldFail = false
    currentTime += 1
    expect(await service.getWeatherData()).toEqual(validWeather)
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(3)
  })
})

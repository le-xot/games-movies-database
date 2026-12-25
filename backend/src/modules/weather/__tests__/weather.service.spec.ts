import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { Logger } from '@backend/utils/logger'
import { WeatherService } from '../weather.service'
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

describe('WeatherService', () => {
  let logSpy: ReturnType<typeof spyOn>
  let errorSpy: ReturnType<typeof spyOn>

  beforeEach(() => {
    logSpy = spyOn(Logger.prototype, 'log').mockImplementation(() => {})
    errorSpy = spyOn(Logger.prototype, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    logSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('caches Open-Meteo current snapshot without logging on success', async () => {
    const getCurrentSnapshot = mock(async () => validWeather)
    const openMeteo = { getCurrentSnapshot } as unknown as OpenMeteoService
    const service = new WeatherService(openMeteo, {
      lat: '54.7783',
      lon: '56.0735',
      city: 'Уфа',
    })

    await service.refresh()

    expect(await service.getWeatherData()).toEqual(validWeather)
    expect(getCurrentSnapshot).toHaveBeenCalledTimes(1)
    expect(getCurrentSnapshot).toHaveBeenCalledWith(54.7783, 56.0735, 'Уфа')
    expect(logSpy).not.toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('skips fetching when coordinates are not configured', async () => {
    const getCurrentSnapshot = mock(async () => validWeather)
    const openMeteo = { getCurrentSnapshot } as unknown as OpenMeteoService
    const service = new WeatherService(openMeteo, {
      lat: undefined,
      lon: undefined,
      city: 'Уфа',
    })

    await service.refresh()

    expect(await service.getWeatherData()).toBeNull()
    expect(getCurrentSnapshot).not.toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('logs an error when Open-Meteo fails', async () => {
    const openMeteo = {
      getCurrentSnapshot: mock(async () => {
        throw new Error('Open-Meteo current weather request failed (503)')
      }),
    } as unknown as OpenMeteoService
    const service = new WeatherService(openMeteo, {
      lat: '54.7783',
      lon: '56.0735',
      city: 'Уфа',
    })

    await service.refresh()

    expect(await service.getWeatherData()).toBeNull()
    expect(logSpy).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalledTimes(2)
    expect(errorSpy.mock.calls[0]?.[0]).toBe('Failed to fetch weather data:')
    expect(String(errorSpy.mock.calls[0]?.[1])).toContain('503')
  })

  it('deduplicates concurrent refresh calls via Singleflight', async () => {
    const { promise: gate, resolve } = Promise.withResolvers<WeatherSnapshot>()
    const getCurrentSnapshot = mock(() => gate)
    const openMeteo = { getCurrentSnapshot } as unknown as OpenMeteoService
    const service = new WeatherService(openMeteo, {
      lat: '54.7783',
      lon: '56.0735',
      city: 'Уфа',
    })

    const first = service.refresh()
    const second = service.refresh()
    resolve(validWeather)
    await Promise.all([first, second])

    expect(getCurrentSnapshot).toHaveBeenCalledTimes(1)
    expect(await service.getWeatherData()).toEqual(validWeather)
  })
})

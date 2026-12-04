import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { Logger } from '@backend/utils/logger'
import { WeatherService } from '../weather.service'
import type { WeatherSnapshot } from '../entities/weather.entity'

const validWeather: WeatherSnapshot = {
  main: {
    temp: 18,
    feels_like: 17,
    humidity: 60,
    pressure: 1012,
  },
  weather: [{ main: 'Clear', description: 'ясно' }],
  wind: { speed: 3.5 },
  visibility: 10000,
  clouds: { all: 0 },
  sys: { sunrise: 1700000000, sunset: 1700040000 },
  name: 'Москва',
}

describe('WeatherService', () => {
  let service: WeatherService
  let logSpy: ReturnType<typeof spyOn>
  let errorSpy: ReturnType<typeof spyOn>
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    service = new WeatherService()
    logSpy = spyOn(Logger.prototype, 'log').mockImplementation(() => {})
    errorSpy = spyOn(Logger.prototype, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    service.onModuleDestroy()
    globalThis.fetch = originalFetch
    logSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('does not log on successful initial and cached fetch', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve(
        new Response(JSON.stringify(validWeather), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    ) as unknown as typeof fetch

    await service.onModuleInit()

    expect(await service.getWeatherData()).toEqual(validWeather)
    expect(logSpy).not.toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('logs an error when OpenWeatherMap responds with non-2xx', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve(new Response('upstream error', { status: 503 })),
    ) as unknown as typeof fetch

    await service.onModuleInit()

    expect(await service.getWeatherData()).toBeNull()
    expect(logSpy).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalledTimes(2)
    expect(errorSpy.mock.calls[0]?.[0]).toBe('Failed to fetch weather data:')
    expect(String(errorSpy.mock.calls[0]?.[1])).toContain('503')
  })

  it('logs an error when response payload does not match WeatherSnapshot', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve(
        new Response(JSON.stringify({ unexpected: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    ) as unknown as typeof fetch

    await service.onModuleInit()

    expect(logSpy).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalledTimes(1)
    expect(String(errorSpy.mock.calls[0]?.[1])).toContain('Unexpected weather API response')
  })
})

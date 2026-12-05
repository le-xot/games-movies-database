import { describe, expect, it, mock } from 'bun:test'
import {
  OpenMeteoService,
  describeWmoCode,
  mapWmoMain,
} from '@backend/modules/weather/open-meteo.service'

const CITY_JSON = {
  id: 1486209,
  name: 'Екатеринбург',
  admin1: 'Свердловская область',
  country: 'Россия',
  latitude: 56.8519,
  longitude: 60.6122,
  timezone: 'Asia/Yekaterinburg',
  population: 1_495_066,
}

const FORECAST_JSON = {
  timezone: 'Asia/Yekaterinburg',
  daily: {
    time: ['2026-12-05'],
    weather_code: [73],
    temperature_2m_min: [-8.4],
    temperature_2m_max: [-2.1],
    apparent_temperature_min: [-13.2],
    apparent_temperature_max: [-6.5],
    precipitation_probability_max: [75],
    rain_sum: [0],
    snowfall_sum: [3.4],
    wind_speed_10m_max: [6.8],
    wind_gusts_10m_max: [13.2],
    uv_index_max: [0.8],
  },
  hourly: {
    time: ['2026-12-05T09:00', '2026-12-05T15:00', '2026-12-05T21:00'],
    temperature_2m: [-7.0, -2.5, -6.1],
    apparent_temperature: [-11.5, -6.8, -10.4],
    precipitation_probability: [40, 75, 50],
    weather_code: [3, 73, 71],
  },
}

describe('OpenMeteoService', () => {
  it('searches cities in Russian and caches getCityById results', async () => {
    const fetchMock = mock(() =>
      Promise.resolve(
        new Response(JSON.stringify({ results: [CITY_JSON] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    )
    const service = new OpenMeteoService({ fetch: fetchMock as unknown as typeof fetch })

    expect(await service.searchCities('а')).toEqual([])
    expect(fetchMock).not.toHaveBeenCalled()

    const cities = await service.searchCities('Екатеринбург')
    expect(cities).toHaveLength(1)
    expect(cities[0]).toMatchObject({
      id: 1486209,
      name: 'Екатеринбург',
      region: 'Свердловская область, Россия',
      timezone: 'Asia/Yekaterinburg',
      utcOffset: 'UTC+5',
    })

    // Повторный getCityById берёт из кэша без сетевого вызова.
    const cached = await service.getCityById(1486209)
    expect(cached?.name).toBe('Екатеринбург')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('fetches and caches daily + daypart forecast', async () => {
    const fetchMock = mock(() =>
      Promise.resolve(
        new Response(JSON.stringify(FORECAST_JSON), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    )
    const service = new OpenMeteoService({ fetch: fetchMock as unknown as typeof fetch })

    const forecast = await service.getDailyForecast(
      56.8519,
      60.6122,
      'Asia/Yekaterinburg',
      '2026-12-05',
    )
    expect(forecast).toMatchObject({
      date: '2026-12-05',
      tempMin: -8.4,
      tempMax: -2.1,
      condition: 'снег',
      precipitationProbability: 75,
      snowCm: 3.4,
      windGustsMs: 13.2,
    })
    expect(forecast?.morning?.temp).toBe(-7)
    expect(forecast?.afternoon?.condition).toBe('снег')
    expect(forecast?.evening?.condition).toBe('небольшой снег')

    await service.getDailyForecast(56.8519, 60.6122, 'Asia/Yekaterinburg', '2026-12-05')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('maps WMO codes with a safe fallback', () => {
    expect(describeWmoCode(0)).toBe('ясно')
    expect(describeWmoCode(95)).toBe('гроза')
    expect(describeWmoCode(999)).toBe('переменная погода')
    expect(mapWmoMain(0)).toBe('Clear')
    expect(mapWmoMain(2)).toBe('Clouds')
    expect(mapWmoMain(45)).toBe('Fog')
    expect(mapWmoMain(53)).toBe('Drizzle')
    expect(mapWmoMain(63)).toBe('Rain')
    expect(mapWmoMain(73)).toBe('Snow')
    expect(mapWmoMain(95)).toBe('Thunderstorm')
  })

  it('fetches current weather snapshot formatted for home widget', async () => {
    const fetchMock = mock(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            current: {
              time: 1_796_490_000,
              temperature_2m: -11.2,
              apparent_temperature: -15.6,
              relative_humidity_2m: 82,
              surface_pressure: 1023.5,
              wind_speed_10m: 1.75,
              cloud_cover: 62,
              weather_code: 2,
            },
            hourly: {
              time: [1_796_486_400, 1_796_490_000],
              visibility: [12_000, 18_500],
            },
            daily: {
              sunrise: [1_796_440_000],
              sunset: [1_796_470_000],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    const service = new OpenMeteoService({ fetch: fetchMock as unknown as typeof fetch })

    const snapshot = await service.getCurrentSnapshot(54.7783, 56.0735, 'Уфа')
    expect(snapshot).toEqual({
      main: {
        temp: -11.2,
        feels_like: -15.6,
        humidity: 82,
        pressure: 1023.5,
      },
      weather: [{ main: 'Clouds', description: 'переменная облачность' }],
      wind: { speed: 1.75 },
      visibility: 18_500,
      clouds: { all: 62 },
      sys: { sunrise: 1_796_440_000, sunset: 1_796_470_000 },
      name: 'Уфа',
    })
  })
})

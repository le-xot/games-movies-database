import { describe, expect, it, mock } from 'bun:test'
import { createTestGateway } from '@backend/__tests__/helpers/gateway-stub'
import { UserRole } from '@gmdb/contract'

const USER = {
  id: 'user-1',
  login: 'ivan',
  role: UserRole.USER,
  profileImageUrl: '',
  color: '#000',
  hasCustomAvatar: false,
  avatarFrameId: null,
  createdAt: '2026-01-01T00:00:00Z',
}

const ADMIN = {
  ...USER,
  id: 'admin-1',
  role: UserRole.ADMIN,
}

const WEATHER = {
  main: { temp: 12.5, feels_like: 10.1, humidity: 60, pressure: 1012 },
  weather: [{ main: 'Clouds', description: 'облачно' }],
  wind: { speed: 3.2 },
  visibility: 10_000,
  clouds: { all: 75 },
  sys: { sunrise: 1, sunset: 2 },
  name: 'Москва',
}

async function getWeather(data: typeof WEATHER | null) {
  const app = createTestGateway({
    weather: { getWeatherData: async () => data },
  })

  const response = await app.handle(new Request('http://localhost/weather'))

  return { status: response.status, body: await response.json() }
}

describe('GET /weather', () => {
  it('returns the current weather', async () => {
    const { status, body } = await getWeather(WEATHER)

    expect(status).toBe(200)
    expect(body).toEqual(WEATHER)
  })

  it('returns 503 with the error envelope when data is not available', async () => {
    const { status, body } = await getWeather(null)

    expect(status).toBe(503)
    expect(body).toEqual({
      statusCode: 503,
      message: 'Weather data is not available yet',
      error: 'Service Unavailable',
    })
  })
})

describe('Weather notification routes', () => {
  it('requires authentication on weather notification endpoints', async () => {
    const app = createTestGateway()
    const res = await app.handle(new Request('http://localhost/weather/notifications'))
    expect(res.status).toBe(401)
  })

  it('searches cities, reads/updates settings and triggers test delivery', async () => {
    const city = {
      id: 1486209,
      name: 'Екатеринбург',
      region: 'Свердловская область, Россия',
      country: 'Россия',
      latitude: 56.8519,
      longitude: 60.6122,
      timezone: 'Asia/Yekaterinburg',
      utcOffset: 'UTC+5',
      population: 1_495_066,
    }
    const status = {
      available: true,
      connected: true,
      telegramUsername: 'ivan',
      enabled: true,
      extended: true,
      cityId: city.id,
      cityName: city.name,
      region: city.region,
      timezone: city.timezone,
      utcOffset: city.utcOffset,
      sendTime: '08:30',
    }
    const updateSettings = mock(async () => status)
    const sendTestNow = mock(async () => ({ ok: true }))
    const app = createTestGateway({
      auth: { resolve: async () => USER },
      weatherNotifications: {
        searchCities: async () => [city],
        getStatus: async () => status,
        updateSettings,
        sendTestNow,
        preview: async () => {
          throw new Error('preview не заглушен')
        },
      },
    })

    const searchRes = await app.handle(
      new Request('http://localhost/weather/cities?q=%D0%95%D0%BA%D0%B0%D1%82', {
        headers: { cookie: 'token=valid' },
      }),
    )
    expect(searchRes.status).toBe(200)
    expect(await searchRes.json()).toEqual([city])

    const patchRes = await app.handle(
      new Request('http://localhost/weather/notifications', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: 'token=valid' },
        body: JSON.stringify({ cityId: city.id, sendTime: '08:30', enabled: true, extended: true }),
      }),
    )
    expect(patchRes.status).toBe(200)
    expect(updateSettings).toHaveBeenCalledWith(USER.id, {
      cityId: city.id,
      sendTime: '08:30',
      enabled: true,
      extended: true,
    })

    const testRes = await app.handle(
      new Request('http://localhost/weather/notifications/test', {
        method: 'POST',
        headers: { cookie: 'token=valid' },
      }),
    )
    expect(testRes.status).toBe(200)
    expect(await testRes.json()).toEqual({ ok: true })
    expect(sendTestNow).toHaveBeenCalledWith(USER.id)
  })

  it('forbids preview for regular user and returns preview payload for admin', async () => {
    const previewResult = {
      city: 'Екатеринбург',
      date: '2026-12-05',
      focus: 'holiday' as const,
      extended: true,
      text: 'Екатеринбург · 5 декабря, суббота\nУтро: −7°, снег\n\nС Днём пряника!',
      length: 66,
      llmUsed: true,
      holidays: ['День пряника'],
      sent: false,
    }
    const preview = mock(async () => previewResult)

    const userApp = createTestGateway({
      auth: { resolve: async () => USER },
      weatherNotifications: {
        searchCities: async () => [],
        getStatus: async () => {
          throw new Error('unused')
        },
        updateSettings: async () => {
          throw new Error('unused')
        },
        sendTestNow: async () => ({ ok: true }),
        preview,
      },
    })
    const forbidden = await userApp.handle(
      new Request('http://localhost/weather/notifications/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: 'token=valid' },
        body: JSON.stringify({ city: 'Екатеринбург', focus: 'holiday' }),
      }),
    )
    expect(forbidden.status).toBe(403)
    expect(preview).not.toHaveBeenCalled()

    const adminApp = createTestGateway({
      auth: { resolve: async () => ADMIN },
      weatherNotifications: {
        searchCities: async () => [],
        getStatus: async () => {
          throw new Error('unused')
        },
        updateSettings: async () => {
          throw new Error('unused')
        },
        sendTestNow: async () => ({ ok: true }),
        preview,
      },
    })
    const okRes = await adminApp.handle(
      new Request('http://localhost/weather/notifications/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: 'token=valid' },
        body: JSON.stringify({ city: 'Екатеринбург', focus: 'holiday', extended: true }),
      }),
    )
    expect(okRes.status).toBe(200)
    expect(await okRes.json()).toEqual(previewResult)
    expect(preview).toHaveBeenCalledWith(ADMIN.id, {
      city: 'Екатеринбург',
      focus: 'holiday',
      extended: true,
    })
  })
})

import { describe, expect, it, mock } from 'bun:test'
import { analyticsPorts } from '@backend/server/wiring/analytics'
import type { QueueService } from '@backend/modules/queue/queue.service'
import type { StatsService } from '@backend/modules/stats/stats.service'
import type { WeatherNotificationService } from '@backend/modules/weather/weather-notification.service'
import type { WeatherService } from '@backend/modules/weather/weather.service'

function build(
  queue: QueueService,
  weatherNotifications: WeatherNotificationService = {} as unknown as WeatherNotificationService,
) {
  return analyticsPorts({
    weather: {} as unknown as WeatherService,
    weatherNotifications,
    stats: {} as unknown as StatsService,
    queue,
  })
}

describe('analyticsPorts', () => {
  it('форматирует дату очереди в часовом поясе Europe/Moscow независимо от локальной TZ', async () => {
    const createdAt = '2026-01-01T22:30:00.000Z'
    const queue = {
      getQueue: async () => ({
        games: [
          {
            title: 'Game',
            link: '/g',
            posterUrl: '',
            createdAt,
            type: 'WRITTEN' as const,
            genre: null,
          },
        ],
        videos: [],
      }),
    } as unknown as QueueService

    const ports = build(queue)
    const result = await ports.queue.getQueue()

    expect(result.games[0]).toMatchObject({ title: 'Game', link: '/g' })
    expect(result.games[0]?.createdAt).toBe(
      new Date(createdAt).toLocaleDateString('ru-RU', {
        timeZone: 'Europe/Moscow',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }),
    )
    expect(result.games[0]?.createdAt).toContain('2 января')
  })

  it('погода, уведомления погоды и статистика уходят в гейтвей без потери полей', async () => {
    const updateSettings = mock(async () => ({}) as never)
    const preview = mock(async () => ({}) as never)
    const weatherNotifications = {
      updateSettings,
      preview,
    } as unknown as WeatherNotificationService
    const ports = build({} as unknown as QueueService, weatherNotifications)

    expect(ports.weather).toEqual({} as unknown as WeatherService)
    expect(ports.stats).toEqual({} as unknown as StatsService)
    expect(ports.weatherNotifications).toBe(weatherNotifications)

    await ports.weatherNotifications.updateSettings('user-1', { extended: true })
    expect(updateSettings).toHaveBeenCalledWith('user-1', { extended: true })

    await ports.weatherNotifications.preview('admin-1', { city: 'Уфа', extended: true })
    expect(preview).toHaveBeenCalledWith('admin-1', { city: 'Уфа', extended: true })
  })
})

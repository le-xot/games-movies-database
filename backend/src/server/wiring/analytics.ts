import type { GatewayDeps } from '@backend/gateway'
import type { QueueItem } from '@backend/gateway/queue'
import type { Queue } from '@backend/modules/queue/queue.entity'
import type { QueueService } from '@backend/modules/queue/queue.service'
import type { StatsService } from '@backend/modules/stats/stats.service'
import type { WeatherNotificationService } from '@backend/modules/weather/weather-notification.service'
import type { WeatherService } from '@backend/modules/weather/weather.service'

export interface AnalyticsServices {
  weather: WeatherService
  weatherNotifications: WeatherNotificationService
  stats: StatsService
  queue: QueueService
}

const QUEUE_DATE_FORMAT: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
}

function toQueueItem(item: Queue['games'][number]): QueueItem {
  return {
    ...item,
    // Единственное преобразование проводки: ISO → человеческая дата.
    createdAt: new Date(item.createdAt).toLocaleDateString('ru-RU', QUEUE_DATE_FORMAT),
  }
}

/** Читающие порты: погода и статистика — как есть; очередь форматирует дату для UI. */
export function analyticsPorts({
  weather,
  weatherNotifications,
  stats,
  queue,
}: AnalyticsServices): Pick<GatewayDeps, 'weather' | 'weatherNotifications' | 'stats' | 'queue'> {
  return {
    weather,
    weatherNotifications: {
      searchCities: (query) => weatherNotifications.searchCities(query),
      getStatus: (userId) => weatherNotifications.getStatus(userId),
      updateSettings: (userId, input) =>
        weatherNotifications.updateSettings(userId, {
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
          ...(input.cityId !== undefined ? { cityId: input.cityId } : {}),
          ...(input.sendTime !== undefined ? { sendTime: input.sendTime } : {}),
        }),
      sendTestNow: (userId) => weatherNotifications.sendTestNow(userId),
      preview: (userId, input) =>
        weatherNotifications.preview(userId, {
          ...(input.city !== undefined ? { city: input.city } : {}),
          ...(input.cityId !== undefined ? { cityId: input.cityId } : {}),
          ...(input.date !== undefined ? { date: input.date } : {}),
          ...(input.focus !== undefined ? { focus: input.focus } : {}),
          ...(input.send !== undefined ? { send: input.send } : {}),
        }),
    },
    stats,
    queue: {
      getQueue: async () => {
        const domain = await queue.getQueue()

        return {
          games: domain.games.map(toQueueItem),
          videos: domain.videos.map(toQueueItem),
        }
      },
    },
  }
}

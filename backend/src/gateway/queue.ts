import { Elysia, t } from 'elysia'
import { publicErrors } from '@backend/gateway/errors'
import { recordEnumModels } from '@backend/gateway/models'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

const { RecordGenre: recordGenreSchema, RecordType: recordTypeSchema } = recordEnumModels

export const QueueItemDto = t.Object({
  title: t.String(),
  link: t.String(),
  posterUrl: t.String(),
  createdAt: t.String(),
  type: t.Nullable(recordTypeSchema),
  genre: t.Nullable(recordGenreSchema),
})

export const QueueDto = t.Object({
  games: t.Array(QueueItemDto),
  videos: t.Array(QueueItemDto),
})

export const queueModels = { QueueItemDto, QueueDto }

export type QueueItem = typeof QueueItemDto.static
export type Queue = typeof QueueDto.static

export interface QueueReader {
  getQueue(): Promise<Queue>
}

export interface QueueRouteDeps {
  queue: QueueReader
  rateLimit: RateLimiter
}

export function queueRoutes({ queue, rateLimit }: QueueRouteDeps) {
  const limit = rateLimitGuard(rateLimit)

  return new Elysia({ name: 'queue' }).get(
    '/queue',
    async ({ request, server, route }) => {
      await limit({ request, server, route }, RATE_LIMITS.public)

      return await queue.getQueue()
    },
    {
      response: {
        200: QueueDto,
        ...publicErrors(),
      },
    },
  )
}

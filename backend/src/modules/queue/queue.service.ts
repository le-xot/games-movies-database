import { RecordGenre, RecordType } from '@backend/enums'
import type { DrizzleQueueRepository } from './repositories/drizzle-queue.repository'
import type { Queue, QueueItem } from '@backend/modules/queue/queue.entity'

export class QueueService {
  constructor(private readonly queueRepository: DrizzleQueueRepository) {}

  async getQueue(): Promise<Queue> {
    const records = await this.queueRepository.findQueueRecords(RecordType.WRITTEN)

    const toQueueItem = (
      record: (typeof records)[number],
      genre: RecordGenre | null,
    ): QueueItem => ({
      title: record.title,
      posterUrl: record.posterUrl,
      createdAt: record.createdAt,
      link: record.link,
      type: record.type,
      genre,
    })

    const games = records.filter((r) => r.genre === RecordGenre.GAME)
    const videos = records.filter((r) => r.genre !== RecordGenre.GAME && r.genre !== null)

    return {
      games: games.map((game) => toQueueItem(game, null)),
      videos: videos.map((video) => toQueueItem(video, video.genre ?? null)),
    }
  }
}

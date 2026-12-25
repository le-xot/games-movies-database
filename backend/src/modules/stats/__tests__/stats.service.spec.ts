import { beforeEach, describe, expect, it, mock } from 'bun:test'
import { RecordGenre, RecordGrade, RecordStatus } from '@gmdb/contract'
import { createMock } from '@backend/__tests__/helpers/mock-factory'
import { DrizzleStatsRepository } from '../repositories/drizzle-stats.repository'
import { StatsService } from '../stats.service'
import type { RecordsStats } from '../stats.types'

describe('StatsService', () => {
  let service: StatsService
  let mockRepo: DrizzleStatsRepository

  beforeEach(() => {
    mockRepo = createMock(DrizzleStatsRepository)
    service = new StatsService(mockRepo)
  })

  it('delegates getRecordsStats to repository', async () => {
    const stats: RecordsStats = {
      total: 42,
      byGenre: [
        { genre: RecordGenre.GAME, count: 22 },
        { genre: RecordGenre.MOVIE, count: 20 },
      ],
      byStatus: [
        { status: RecordStatus.DONE, count: 30 },
        { status: RecordStatus.QUEUE, count: 12 },
      ],
      byGrade: [{ grade: RecordGrade.RECOMMEND, count: 25 }],
      byFriendsGrade: [
        { grade: RecordGrade.LIKE, count: 10 },
        { grade: RecordGrade.RECOMMEND, count: 30 },
      ],
      byFriendsGenreGrade: [
        { genre: RecordGenre.GAME, grade: RecordGrade.RECOMMEND, count: 5 },
        { genre: RecordGenre.MOVIE, grade: RecordGrade.LIKE, count: 3 },
      ],
      byGenreStatus: [
        { genre: RecordGenre.GAME, status: RecordStatus.DROP, count: 4 },
        { genre: RecordGenre.MOVIE, status: RecordStatus.DONE, count: 18 },
      ],
      byGenreGrade: [
        { genre: RecordGenre.GAME, grade: RecordGrade.BEER, count: 9 },
        { genre: RecordGenre.MOVIE, grade: RecordGrade.LIKE, count: 12 },
      ],
    }
    mockRepo.getRecordsStats = mock(() => Promise.resolve(stats))

    const result = await service.getRecordsStats()

    expect(result).toBe(stats)
    expect(mockRepo.getRecordsStats).toHaveBeenCalledTimes(1)
  })
})

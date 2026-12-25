import type { DrizzleStatsRepository } from '@backend/modules/stats/repositories/drizzle-stats.repository'
import type { RecordsStats } from '@backend/modules/stats/stats.types'

export class StatsService {
  constructor(private readonly statsRepository: DrizzleStatsRepository) {}

  async getRecordsStats(): Promise<RecordsStats> {
    return await this.statsRepository.getRecordsStats()
  }
}

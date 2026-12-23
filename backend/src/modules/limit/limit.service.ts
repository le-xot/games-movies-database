import { Logger } from '@backend/utils/logger'
import type { DrizzleLimitRepository } from './repositories/drizzle-limit.repository'
import type { ChangeLimitInput, LimitSnapshot } from '@backend/modules/limit/limit.entity'

export class LimitService {
  private readonly logger = new Logger(LimitService.name)
  constructor(private readonly limitRepository: DrizzleLimitRepository) {}

  getLimits(): Promise<LimitSnapshot[]> {
    return this.limitRepository.findAll()
  }

  changeLimit(limitData: ChangeLimitInput): Promise<LimitSnapshot> {
    this.logger.log(`changeLimit name=${limitData.name} quantity=${limitData.quantity}`)
    return this.limitRepository.upsert(limitData.name, limitData.quantity)
  }
}

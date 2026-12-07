import { limits } from '@gmd/database/schema'
import { DrizzleService } from '@backend/database/drizzle.service'
import { LimitType } from '@backend/enums'
import { LimitDomain } from '../entities/limit.entity'

export class DrizzleLimitRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async findAll(): Promise<LimitDomain[]> {
    return await this.drizzle.db.query.limits.findMany()
  }

  async upsert(name: LimitType, value: number): Promise<LimitDomain> {
    const [limit] = await this.drizzle.db
      .insert(limits)
      .values({ name, quantity: value })
      .onConflictDoUpdate({
        target: limits.name,
        set: { quantity: value },
      })
      .returning()
    if (!limit) throw new Error(`Failed to upsert limit ${name}`)
    return limit
  }
}

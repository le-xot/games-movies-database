import { limits } from '@gmdb/database/schema'
import type { LimitDomain } from '../entities/limit.entity'
import type { DrizzleService } from '@backend/database/drizzle.service'
import type { LimitType } from '@gmdb/contract'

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

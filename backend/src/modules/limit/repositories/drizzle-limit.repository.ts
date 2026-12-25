import { limits } from '@gmdb/database/schema'
import { asc } from 'drizzle-orm'
import type { LimitDomain } from '../limit.types'
import type { DrizzleService } from '@backend/database/drizzle.service'
import type { LimitType } from '@gmdb/contract'

export class DrizzleLimitRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async findAll(): Promise<LimitDomain[]> {
    return await this.drizzle.db.query.limits.findMany({
      orderBy: [asc(limits.name)],
    })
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

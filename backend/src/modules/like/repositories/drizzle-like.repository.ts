import crypto from 'node:crypto'
import { likes, records } from '@gmdb/database/schema'
import { and, eq } from 'drizzle-orm'
import type { LikeDomain } from '../entities/like-domain.entity'
import type { DrizzleService } from '@backend/database/drizzle.service'

export class DrizzleLikeRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async recordExists(recordId: number): Promise<boolean> {
    const record = await this.drizzle.db.query.records.findFirst({
      where: eq(records.id, recordId),
      columns: { id: true },
    })

    return Boolean(record)
  }

  async create(userId: string, recordId: number): Promise<LikeDomain | null> {
    const [like] = await this.drizzle.db
      .insert(likes)
      .values({ id: crypto.randomUUID(), userId, recordId })
      .onConflictDoNothing({ target: [likes.userId, likes.recordId] })
      .returning()
    return like ?? null
  }

  async deleteByUserAndRecord(userId: string, recordId: number): Promise<number> {
    const deleted = await this.drizzle.db
      .delete(likes)
      .where(and(eq(likes.userId, userId), eq(likes.recordId, recordId)))
      .returning({ id: likes.id })
    return deleted.length
  }
}

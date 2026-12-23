import crypto from 'node:crypto'
import { likes, records } from '@gmd/database/schema'
import { and, count, eq } from 'drizzle-orm'
import type { LikeDomain } from '../entities/like-domain.entity'
import type { DrizzleService } from '@backend/database/drizzle.service'

export class DrizzleLikeRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async findByUserAndRecord(userId: string, recordId: number): Promise<LikeDomain | null> {
    return (
      (await this.drizzle.db.query.likes.findFirst({
        where: and(eq(likes.userId, userId), eq(likes.recordId, recordId)),
      })) ?? null
    )
  }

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

  async findByRecord(recordId: number): Promise<LikeDomain[]> {
    return await this.drizzle.db.query.likes.findMany({ where: eq(likes.recordId, recordId) })
  }

  async findByUser(userId: string): Promise<LikeDomain[]> {
    return await this.drizzle.db.query.likes.findMany({ where: eq(likes.userId, userId) })
  }

  async findMany(skip: number, take: number): Promise<LikeDomain[]> {
    return await this.drizzle.db.query.likes.findMany({ limit: take, offset: skip })
  }

  async countAll(): Promise<number> {
    const [result] = await this.drizzle.db.select({ value: count() }).from(likes)
    return result?.value ?? 0
  }
}

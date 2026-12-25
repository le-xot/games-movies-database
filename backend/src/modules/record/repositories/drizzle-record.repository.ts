import { likes, records, suggestionOwnerships } from '@gmdb/database/schema'
import { and, asc, count, desc, eq, inArray } from 'drizzle-orm'
import { ciContains, ciOrder } from '@backend/database/collation'
import type { DrizzleService } from '@backend/database/drizzle.service'
import type {
  CreateRecordData,
  RecordFilterOptions,
  RecordSortOptions,
  RecordWithRelations,
  UpdateRecordData,
} from '@backend/modules/record/record.types'

export class DrizzleRecordRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async create(data: CreateRecordData): Promise<RecordWithRelations> {
    return await this.drizzle.db.transaction(async (tx) => {
      const [record] = await tx
        .insert(records)
        .values({
          title: data.title,
          posterUrl: data.posterUrl,
          genre: data.genre,
          link: data.link,
          status: data.status,
          type: data.type,
          grade: data.grade ?? null,
          extra: data.extra,
        })
        .returning()

      if (!record) throw new Error('Failed to create record')

      if (data.userId) {
        await tx.insert(suggestionOwnerships).values({ recordId: record.id, userId: data.userId })
      }

      return record
    })
  }

  async findById(id: number): Promise<RecordWithRelations | null> {
    return (
      (await this.drizzle.db.query.records.findFirst({
        where: eq(records.id, id),
        with: { likes: { orderBy: [asc(likes.createdAt), asc(likes.id)] } },
      })) ?? null
    )
  }

  private buildWhere(filters: RecordFilterOptions) {
    const conditions = []

    const search = filters.search?.trim()
    if (search) {
      conditions.push(ciContains(records.title, search))
    }
    if (filters.status?.length) conditions.push(inArray(records.status, filters.status))
    if (filters.type) conditions.push(eq(records.type, filters.type))
    if (filters.grade?.length) conditions.push(inArray(records.grade, filters.grade))
    if (filters.genre) conditions.push(eq(records.genre, filters.genre))

    return conditions.length > 0 ? and(...conditions) : undefined
  }

  async findAll(
    filters: RecordFilterOptions,
    sort: RecordSortOptions,
    pagination: { skip: number; take: number },
  ): Promise<RecordWithRelations[]> {
    const dir = sort.direction === 'desc' ? 'desc' : 'asc'
    const idOrder = dir === 'desc' ? desc(records.id) : asc(records.id)
    const orderBy = sort.orderBy === 'title' ? [ciOrder(records.title, dir), idOrder] : [idOrder]

    return await this.drizzle.db.query.records.findMany({
      where: this.buildWhere(filters),
      with: { likes: { orderBy: [asc(likes.createdAt), asc(likes.id)] } },
      orderBy,
      limit: pagination.take,
      offset: pagination.skip,
    })
  }

  async count(filters: RecordFilterOptions): Promise<number> {
    const [result] = await this.drizzle.db
      .select({ value: count() })
      .from(records)
      .where(this.buildWhere(filters))
    return result?.value ?? 0
  }

  async update(id: number, data: UpdateRecordData): Promise<RecordWithRelations> {
    const values: UpdateRecordData = Object.fromEntries(
      Object.entries(data).filter(([, value]) => value !== undefined),
    )
    if (Object.keys(values).length === 0) {
      const existing = await this.findById(id)
      if (!existing) throw new Error(`Record ${id} not found`)
      return existing
    }
    return await this.drizzle.db.transaction(async (tx) => {
      await tx.update(records).set(values).where(eq(records.id, id))
      const updated = await tx.query.records.findFirst({
        where: eq(records.id, id),
        with: { likes: { orderBy: [asc(likes.createdAt), asc(likes.id)] } },
      })
      if (!updated) throw new Error(`Record ${id} not found`)
      return updated
    })
  }

  async delete(id: number): Promise<void> {
    await this.drizzle.db.delete(records).where(eq(records.id, id))
  }
}

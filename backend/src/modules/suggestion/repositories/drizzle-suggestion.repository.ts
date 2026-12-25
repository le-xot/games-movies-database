import { RecordStatus, RecordType } from '@gmdb/contract'
import {
  likes,
  limits,
  recordRatings,
  records,
  suggestionOwnerships,
  suggestionRules,
} from '@gmdb/database/schema'
import { and, count, eq, inArray, or, sql, type SQL } from 'drizzle-orm'
import { BadRequestError } from '@backend/utils/errors'
import type { DrizzleService } from '@backend/database/drizzle.service'
import type { LimitDomain } from '@backend/modules/limit/entities/limit.entity'
import type { RecordWithRelations } from '@backend/modules/record/entities/record-domain.entity'
import type { SuggestionRulesDomain } from '@backend/modules/suggestion/entities/suggestion-rules.entity'
import type { LimitType, RecordGenre } from '@gmdb/contract'

const MAX_SUGGESTIONS_LIST = 500

export interface CreateSuggestionData {
  title: string
  posterUrl: string
  genre: RecordGenre
  link: string
}

export interface SuggestionFilters {
  type?: RecordType
  types?: RecordType[]
  statuses?: string[]
}

export class DrizzleSuggestionRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async findAllRules(): Promise<SuggestionRulesDomain[]> {
    return await this.drizzle.db.select().from(suggestionRules)
  }

  async findRuleByGenre(genre: RecordGenre): Promise<SuggestionRulesDomain | null> {
    return (
      (await this.drizzle.db.query.suggestionRules.findFirst({
        where: eq(suggestionRules.genre, genre),
      })) ?? null
    )
  }

  async upsertRule(genre: RecordGenre, permission: boolean): Promise<SuggestionRulesDomain> {
    const [rule] = await this.drizzle.db
      .insert(suggestionRules)
      .values({ genre, permission })
      .onConflictDoUpdate({
        target: suggestionRules.genre,
        set: { permission },
      })
      .returning()
    if (!rule) throw new Error('Failed to upsert suggestion rule')
    return rule
  }

  async findLimit(limitType: LimitType): Promise<LimitDomain | null> {
    return (
      (await this.drizzle.db.query.limits.findFirst({ where: eq(limits.name, limitType) })) ?? null
    )
  }

  async countUserSuggestions(userId: string, type: RecordType): Promise<number> {
    const [result] = await this.drizzle.db
      .select({ value: count() })
      .from(suggestionOwnerships)
      .innerJoin(records, eq(suggestionOwnerships.recordId, records.id))
      .where(and(eq(suggestionOwnerships.userId, userId), eq(records.type, type)))
    return result?.value ?? 0
  }

  /**
   * Атомарно проверяет лимит пользователя и дубликат `(link, genre)` под
   * advisory-локами в одной транзакции, исключая TOCTOU-гонку после внешнего
   * HTTP-запроса к провайдеру.
   */
  async createSuggestion(
    data: CreateSuggestionData,
    userId: string,
    maxSuggestions?: number,
  ): Promise<RecordWithRelations> {
    return await this.drizzle.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`suggest:user:${userId}`}))`)
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`suggest:link:${data.link}:${data.genre}`}))`,
      )

      if (maxSuggestions !== undefined) {
        const [userCount] = await tx
          .select({ value: count() })
          .from(suggestionOwnerships)
          .innerJoin(records, eq(suggestionOwnerships.recordId, records.id))
          .where(
            and(eq(suggestionOwnerships.userId, userId), eq(records.type, RecordType.SUGGESTION)),
          )
        if ((userCount?.value ?? 0) >= maxSuggestions) {
          throw new BadRequestError('Достигнут лимит предложений')
        }
      }

      const [duplicate] = await tx
        .select({ id: records.id })
        .from(records)
        .where(
          and(
            eq(records.link, data.link),
            eq(records.genre, data.genre),
            inArray(records.type, [RecordType.SUGGESTION, RecordType.WRITTEN]),
          ),
        )
        .limit(1)
      if (duplicate) {
        throw new BadRequestError('Запись с такой ссылкой уже существует')
      }

      const [record] = await tx
        .insert(records)
        .values({
          title: data.title,
          posterUrl: data.posterUrl,
          genre: data.genre,
          link: data.link,
          status: RecordStatus.QUEUE,
          type: RecordType.SUGGESTION,
        })
        .returning()
      if (!record) throw new Error('Failed to create suggestion record')

      await tx.insert(suggestionOwnerships).values({
        userId,
        recordId: record.id,
      })

      const created = await tx.query.records.findFirst({
        where: eq(records.id, record.id),
        with: { suggestionOwnership: true, likes: true },
      })
      if (!created) throw new Error('Failed to load created suggestion')

      return created
    })
  }

  async findSuggestions(filters: SuggestionFilters): Promise<RecordWithRelations[]> {
    let where: SQL | undefined

    if (filters.types && filters.types.length > 0) {
      where = or(
        ...filters.types.map((type) => {
          if (filters.statuses && filters.statuses.length > 0 && type !== RecordType.SUGGESTION) {
            return and(
              eq(records.type, type),
              inArray(records.status, filters.statuses as RecordStatus[]),
            )
          }
          return eq(records.type, type)
        }),
      )
    } else if (filters.type) {
      where = eq(records.type, filters.type)
    }

    return await this.drizzle.db.query.records.findMany({
      where,
      limit: MAX_SUGGESTIONS_LIST,
      with: {
        suggestionOwnership: { with: { user: true } },
        likes: { with: { user: true } },
      },
    })
  }

  async deleteOwnedSuggestion(
    recordId: number,
    userId: string,
  ): Promise<
    | { outcome: 'deleted'; genre: RecordGenre | null }
    | { outcome: 'not_found' }
    | { outcome: 'forbidden' }
    | { outcome: 'not_suggestion' }
  > {
    return await this.drizzle.db.transaction(async (tx) => {
      const [record] = await tx
        .select({ id: records.id, type: records.type, genre: records.genre })
        .from(records)
        .where(eq(records.id, recordId))
        .for('update')
      if (!record) return { outcome: 'not_found' }

      const [owner] = await tx
        .select({ userId: suggestionOwnerships.userId })
        .from(suggestionOwnerships)
        .where(eq(suggestionOwnerships.recordId, recordId))
      if (!owner || owner.userId !== userId) return { outcome: 'forbidden' }

      if (record.type !== RecordType.SUGGESTION) return { outcome: 'not_suggestion' }

      await tx.delete(likes).where(eq(likes.recordId, recordId))
      await tx.delete(recordRatings).where(eq(recordRatings.recordId, recordId))
      await tx.delete(records).where(eq(records.id, recordId))
      return { outcome: 'deleted', genre: record.genre }
    })
  }
}

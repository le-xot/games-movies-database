import { records, userAccounts, users } from '@gmdb/database/schema'
import { eq, sql } from 'drizzle-orm'
import type { DrizzleService } from '@backend/database/drizzle.service'

export interface KnownImageUrlChecker {
  exists(url: string): Promise<boolean>
}

/**
 * Проверяет, ссылается ли БД на данный внешний URL постера или аватара.
 * Позволяет проксировать легаси/кастомные постеры админа без открытия
 * `/api/img` на произвольные URL из интернета.
 */
export class DrizzleImgUrlRepository implements KnownImageUrlChecker {
  constructor(private readonly drizzle: DrizzleService) {}

  async exists(url: string): Promise<boolean> {
    const [recordMatch] = await this.drizzle.db
      .select({ one: sql<number>`1` })
      .from(records)
      .where(eq(records.posterUrl, url))
      .limit(1)
    if (recordMatch) return true

    const [userMatch] = await this.drizzle.db
      .select({ one: sql<number>`1` })
      .from(users)
      .where(eq(users.profileImageUrl, url))
      .limit(1)
    if (userMatch) return true

    const [accountMatch] = await this.drizzle.db
      .select({ one: sql<number>`1` })
      .from(userAccounts)
      .where(eq(userAccounts.platformAvatar, url))
      .limit(1)

    return Boolean(accountMatch)
  }
}

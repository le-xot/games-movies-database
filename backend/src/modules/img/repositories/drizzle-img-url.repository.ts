import { records, userAccounts, users } from '@gmdb/database/schema'
import { sql } from 'drizzle-orm'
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
    const [row] = await this.drizzle.db.execute<{ found: boolean }>(sql`
      SELECT (
        EXISTS (SELECT 1 FROM ${records} WHERE ${records.posterUrl} = ${url})
        OR EXISTS (SELECT 1 FROM ${users} WHERE ${users.profileImageUrl} = ${url})
        OR EXISTS (SELECT 1 FROM ${userAccounts} WHERE ${userAccounts.platformAvatar} = ${url})
      ) AS "found"
    `)
    return Boolean(row?.found)
  }
}

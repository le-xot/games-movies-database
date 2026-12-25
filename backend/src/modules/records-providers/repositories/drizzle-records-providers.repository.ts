import { records } from '@gmdb/database/schema'
import { and, eq } from 'drizzle-orm'
import type { DrizzleService } from '@backend/database/drizzle.service'
import type { RecordDomain } from '@backend/modules/record/entities/record-domain.entity'
import type { RecordGenre } from '@gmdb/contract'

export class DrizzleRecordsProvidersRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async findRecordByLinkAndGenre(link: string, genre: RecordGenre): Promise<RecordDomain | null> {
    return (
      (await this.drizzle.db.query.records.findFirst({
        where: and(eq(records.link, link), eq(records.genre, genre)),
      })) ?? null
    )
  }
}

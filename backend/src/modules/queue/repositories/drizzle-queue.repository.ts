import { RecordStatus } from '@gmdb/contract'
import { records } from '@gmdb/database/schema'
import { and, asc, eq, inArray } from 'drizzle-orm'
import type { DrizzleService } from '@backend/database/drizzle.service'
import type { RecordWithRelations } from '@backend/modules/record/record.types'
import type { RecordType } from '@gmdb/contract'

export class DrizzleQueueRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async findQueueRecords(type: RecordType): Promise<RecordWithRelations[]> {
    return await this.drizzle.db.query.records.findMany({
      where: and(
        inArray(records.status, [RecordStatus.QUEUE, RecordStatus.PROGRESS]),
        eq(records.type, type),
      ),
      orderBy: [asc(records.id)],
    })
  }
}

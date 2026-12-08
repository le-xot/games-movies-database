import { poe2Events, poe2Profile } from '@gmd/database/schema'
import { asc, eq } from 'drizzle-orm'
import { DrizzleService } from '@backend/database/drizzle.service'
import {
  DEFAULT_POE2_PROFILE_ID,
  type Poe2EventInsert,
  type Poe2ProfileUpsert,
  type Poe2Repository,
} from '../poe2.service'
import type { Poe2EventRecord, Poe2ProfileRecord } from '../poe2.types'

export class DrizzlePoe2Repository implements Poe2Repository {
  constructor(private readonly drizzle: DrizzleService) {}

  async findProfile(): Promise<Poe2ProfileRecord | null> {
    const [row] = await this.drizzle.db
      .select()
      .from(poe2Profile)
      .where(eq(poe2Profile.id, DEFAULT_POE2_PROFILE_ID))
      .limit(1)

    return row ?? null
  }

  async upsertProfile(data: Poe2ProfileUpsert): Promise<Poe2ProfileRecord> {
    const now = new Date().toISOString()
    const [row] = await this.drizzle.db
      .insert(poe2Profile)
      .values({
        id: DEFAULT_POE2_PROFILE_ID,
        ...data,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: poe2Profile.id,
        set: {
          ...data,
          updatedAt: now,
        },
      })
      .returning()

    if (!row) {
      throw new Error('Failed to upsert poe2_profile')
    }

    return row
  }

  async findAllEvents(): Promise<Poe2EventRecord[]> {
    return await this.drizzle.db
      .select()
      .from(poe2Events)
      .orderBy(asc(poe2Events.occurredAt), asc(poe2Events.id))
  }

  async insertEvents(events: Poe2EventInsert[]): Promise<number> {
    if (events.length === 0) return 0

    const inserted = await this.drizzle.db
      .insert(poe2Events)
      .values(events)
      .onConflictDoNothing({ target: poe2Events.fingerprint })
      .returning({ id: poe2Events.id })

    return inserted.length
  }

  async clearEvents(): Promise<void> {
    await this.drizzle.db.delete(poe2Events)
  }
}

import { poe2Events, poe2Profile } from '@gmd/database/schema'
import { asc, eq } from 'drizzle-orm'
import { DrizzleService } from '@backend/database/drizzle.service'
import {
  DEFAULT_POE2_PROFILE_ID,
  defaultPoe2ProfileData,
  type Poe2EventInsert,
  type Poe2ProfileSettingsPatch,
  type Poe2ProfileTelemetryPatch,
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

  private async upsertProfilePatch(
    patch: Poe2ProfileSettingsPatch | Poe2ProfileTelemetryPatch,
  ): Promise<Poe2ProfileRecord> {
    const now = new Date().toISOString()
    const defaults = defaultPoe2ProfileData()
    const [row] = await this.drizzle.db
      .insert(poe2Profile)
      .values({
        id: DEFAULT_POE2_PROFILE_ID,
        ...defaults,
        ...patch,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: poe2Profile.id,
        set: {
          ...patch,
          updatedAt: now,
        },
      })
      .returning()

    if (!row) {
      throw new Error('Failed to upsert poe2_profile')
    }

    return row
  }

  patchProfileSettings(patch: Poe2ProfileSettingsPatch): Promise<Poe2ProfileRecord> {
    return this.upsertProfilePatch(patch)
  }

  patchProfileTelemetry(patch: Poe2ProfileTelemetryPatch): Promise<Poe2ProfileRecord> {
    return this.upsertProfilePatch(patch)
  }

  async findAllEvents(): Promise<Poe2EventRecord[]> {
    return await this.drizzle.db
      .select()
      .from(poe2Events)
      .orderBy(asc(poe2Events.occurredAt), asc(poe2Events.id))
  }

  async insertEvents(events: Poe2EventInsert[]): Promise<Poe2EventRecord[]> {
    if (events.length === 0) return []

    return await this.drizzle.db
      .insert(poe2Events)
      .values(events)
      .onConflictDoNothing({ target: poe2Events.fingerprint })
      .returning()
  }

  async resetEventsAndTelemetry(): Promise<void> {
    const now = new Date().toISOString()
    const defaults = defaultPoe2ProfileData()

    await this.drizzle.db.transaction(async (tx) => {
      await tx.delete(poe2Events)
      await tx
        .insert(poe2Profile)
        .values({
          id: DEFAULT_POE2_PROFILE_ID,
          ...defaults,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: poe2Profile.id,
          set: {
            currentLevel: 0,
            currentZone: null,
            currentZoneId: null,
            currentAreaLevel: null,
            lastEventAt: null,
            updatedAt: now,
          },
        })
    })
  }
}

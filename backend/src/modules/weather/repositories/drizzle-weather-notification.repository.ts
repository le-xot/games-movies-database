import { DrizzleService } from '@backend/database/drizzle.service'
import { telegramNotificationChats, weatherNotificationSubscriptions } from '@gmd/database/schema'
import { eq } from 'drizzle-orm'
import type { SelectRow } from '@gmd/database'

export type WeatherNotificationSubscriptionRecord = SelectRow<'weatherNotificationSubscriptions'>

export interface WeatherNotificationSubscriptionWithChat extends WeatherNotificationSubscriptionRecord {
  chatId: string
  telegramUsername: string | null
}

export interface WeatherNotificationUpsertData {
  enabled: boolean
  extended: boolean
  cityId: number
  cityName: string
  region: string | null
  latitude: number
  longitude: number
  timezone: string
  sendTime: string
}

export class DrizzleWeatherNotificationRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async findByUserId(userId: string): Promise<WeatherNotificationSubscriptionRecord | null> {
    return (
      (await this.drizzle.db.query.weatherNotificationSubscriptions.findFirst({
        where: eq(weatherNotificationSubscriptions.userId, userId),
      })) ?? null
    )
  }

  async findAllEnabledWithChats(): Promise<WeatherNotificationSubscriptionWithChat[]> {
    const rows = await this.drizzle.db
      .select({
        subscription: weatherNotificationSubscriptions,
        chatId: telegramNotificationChats.chatId,
        telegramUsername: telegramNotificationChats.telegramUsername,
      })
      .from(weatherNotificationSubscriptions)
      .innerJoin(
        telegramNotificationChats,
        eq(weatherNotificationSubscriptions.userId, telegramNotificationChats.userId),
      )
      .where(eq(weatherNotificationSubscriptions.enabled, true))

    return rows.map((row) => ({
      ...row.subscription,
      chatId: row.chatId,
      telegramUsername: row.telegramUsername,
    }))
  }

  async upsert(
    userId: string,
    data: WeatherNotificationUpsertData,
  ): Promise<WeatherNotificationSubscriptionRecord> {
    const [existing] = await this.drizzle.db
      .select()
      .from(weatherNotificationSubscriptions)
      .where(eq(weatherNotificationSubscriptions.userId, userId))

    if (existing) {
      const [updated] = await this.drizzle.db
        .update(weatherNotificationSubscriptions)
        .set(data)
        .where(eq(weatherNotificationSubscriptions.userId, userId))
        .returning()
      if (!updated) throw new Error('Failed to update weather subscription')
      return updated
    }

    const [created] = await this.drizzle.db
      .insert(weatherNotificationSubscriptions)
      .values({ userId, ...data })
      .returning()
    if (!created) throw new Error('Failed to create weather subscription')
    return created
  }

  async setEnabled(
    userId: string,
    enabled: boolean,
  ): Promise<WeatherNotificationSubscriptionRecord | null> {
    const [updated] = await this.drizzle.db
      .update(weatherNotificationSubscriptions)
      .set({ enabled })
      .where(eq(weatherNotificationSubscriptions.userId, userId))
      .returning()
    return updated ?? null
  }
}

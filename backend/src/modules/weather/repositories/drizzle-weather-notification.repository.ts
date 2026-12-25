import { telegramNotificationChats, weatherNotificationSubscriptions } from '@gmdb/database/schema'
import { eq } from 'drizzle-orm'
import type { DrizzleService } from '@backend/database/drizzle.service'
import type { SelectRow } from '@gmdb/database'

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
    const [saved] = await this.drizzle.db
      .insert(weatherNotificationSubscriptions)
      .values({ userId, ...data })
      .onConflictDoUpdate({
        target: weatherNotificationSubscriptions.userId,
        set: data,
      })
      .returning()
    if (!saved) throw new Error('Failed to upsert weather subscription')
    return saved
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

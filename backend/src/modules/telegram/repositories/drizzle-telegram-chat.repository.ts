import { telegramNotificationChats } from '@gmd/database/schema'
import { and, eq, ne } from 'drizzle-orm'
import type { DrizzleService } from '@backend/database/drizzle.service'
import type { SelectRow } from '@gmd/database'

export type TelegramNotificationChatRecord = SelectRow<'telegramNotificationChats'>

export class DrizzleTelegramChatRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async findByUserId(userId: string): Promise<TelegramNotificationChatRecord | null> {
    return (
      (await this.drizzle.db.query.telegramNotificationChats.findFirst({
        where: eq(telegramNotificationChats.userId, userId),
      })) ?? null
    )
  }

  async findByChatId(chatId: string): Promise<TelegramNotificationChatRecord | null> {
    return (
      (await this.drizzle.db.query.telegramNotificationChats.findFirst({
        where: eq(telegramNotificationChats.chatId, chatId),
      })) ?? null
    )
  }

  async upsert(data: {
    userId: string
    chatId: string
    telegramUsername: string | null
  }): Promise<TelegramNotificationChatRecord> {
    return await this.drizzle.db.transaction(async (tx) => {
      await tx
        .delete(telegramNotificationChats)
        .where(
          and(
            eq(telegramNotificationChats.chatId, data.chatId),
            ne(telegramNotificationChats.userId, data.userId),
          ),
        )

      const [updated] = await tx
        .update(telegramNotificationChats)
        .set({ chatId: data.chatId, telegramUsername: data.telegramUsername })
        .where(eq(telegramNotificationChats.userId, data.userId))
        .returning()
      if (updated) return updated

      const [created] = await tx.insert(telegramNotificationChats).values(data).returning()
      if (!created) throw new Error('Failed to create telegram notification chat')
      return created
    })
  }

  async deleteByUserId(userId: string): Promise<void> {
    await this.drizzle.db
      .delete(telegramNotificationChats)
      .where(eq(telegramNotificationChats.userId, userId))
  }

  async deleteByChatId(chatId: string): Promise<void> {
    await this.drizzle.db
      .delete(telegramNotificationChats)
      .where(eq(telegramNotificationChats.chatId, chatId))
  }
}

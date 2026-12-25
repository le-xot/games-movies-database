import { telegramNotificationChats } from '@gmdb/database/schema'
import { and, eq, ne, sql } from 'drizzle-orm'
import type { DrizzleService } from '@backend/database/drizzle.service'
import type { SelectRow } from '@gmdb/database'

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
      const lockKeys = [`tg-chat:chat:${data.chatId}`, `tg-chat:user:${data.userId}`].sort()
      for (const key of lockKeys) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${key}))`)
      }

      await tx
        .delete(telegramNotificationChats)
        .where(
          and(
            eq(telegramNotificationChats.chatId, data.chatId),
            ne(telegramNotificationChats.userId, data.userId),
          ),
        )

      const [saved] = await tx
        .insert(telegramNotificationChats)
        .values(data)
        .onConflictDoUpdate({
          target: telegramNotificationChats.userId,
          set: { chatId: data.chatId, telegramUsername: data.telegramUsername },
        })
        .returning()
      if (!saved) throw new Error('Failed to upsert telegram notification chat')
      return saved
    })
  }

  async deleteByUserId(userId: string): Promise<void> {
    await this.drizzle.db
      .delete(telegramNotificationChats)
      .where(eq(telegramNotificationChats.userId, userId))
  }
}

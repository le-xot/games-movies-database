DROP INDEX "wordle_notification_subscriptions_chatId_key";--> statement-breakpoint
ALTER TABLE "wordle_notification_subscriptions" DROP COLUMN "chatId";--> statement-breakpoint
ALTER TABLE "wordle_notification_subscriptions" DROP COLUMN "telegramUsername";
INSERT INTO "telegram_notification_chats" ("userId", "chatId", "telegramUsername", "createdAt")
SELECT "userId", "chatId", "telegramUsername", "createdAt"
FROM "wordle_notification_subscriptions"
ON CONFLICT DO NOTHING;

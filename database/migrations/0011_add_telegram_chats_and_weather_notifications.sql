CREATE TABLE "telegram_notification_chats" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"chatId" text NOT NULL,
	"telegramUsername" text,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "weather_notification_subscriptions" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"cityId" integer NOT NULL,
	"cityName" text NOT NULL,
	"region" text,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"timezone" text NOT NULL,
	"sendTime" text NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
ALTER TABLE "telegram_notification_chats" ADD CONSTRAINT "telegram_notification_chats_userid_fkey" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "weather_notification_subscriptions" ADD CONSTRAINT "weather_notification_subscriptions_userid_fkey" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "telegram_notification_chats_userId_key" ON "telegram_notification_chats" USING btree ("userId");--> statement-breakpoint
CREATE UNIQUE INDEX "telegram_notification_chats_chatId_key" ON "telegram_notification_chats" USING btree ("chatId");--> statement-breakpoint
CREATE UNIQUE INDEX "weather_notification_subscriptions_userId_key" ON "weather_notification_subscriptions" USING btree ("userId");
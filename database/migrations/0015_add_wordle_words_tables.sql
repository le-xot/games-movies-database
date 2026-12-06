CREATE TABLE "wordle_daily_words" (
	"date" date PRIMARY KEY NOT NULL,
	"word" text NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wordle_words" (
	"word" text PRIMARY KEY NOT NULL,
	"isAnswer" boolean DEFAULT false NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wordle_daily_words" ADD CONSTRAINT "wordle_daily_words_word_fkey" FOREIGN KEY ("word") REFERENCES "public"."wordle_words"("word") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "wordle_daily_words_word_idx" ON "wordle_daily_words" USING btree ("word");--> statement-breakpoint
CREATE INDEX "wordle_words_answer_enabled_idx" ON "wordle_words" USING btree ("isAnswer","enabled");
-- allow-destructive-migration: recreate likes_recordId_fkey with ON DELETE CASCADE
ALTER TABLE "likes" DROP CONSTRAINT "likes_recordId_fkey";
--> statement-breakpoint
-- allow-destructive-migration: recreate record_ratings_recordId_fkey with ON DELETE CASCADE
ALTER TABLE "record_ratings" DROP CONSTRAINT "record_ratings_recordId_fkey";
--> statement-breakpoint
-- allow-destructive-migration: replace redundant unique index with primary key on limits.name
DROP INDEX "limits_name_key";--> statement-breakpoint
-- allow-destructive-migration: replace C-collated records_title_idx with pg_c_utf8 lower index matching ciOrder
DROP INDEX "records_title_idx";--> statement-breakpoint
-- allow-destructive-migration: replace users_login_idx with unique case-insensitive users_login_lower_key
DROP INDEX "users_login_idx";--> statement-breakpoint
-- allow-destructive-migration: replace non-unique users_login_lower_idx with unique users_login_lower_key
DROP INDEX "users_login_lower_idx";--> statement-breakpoint
-- allow-destructive-migration: reorder composite index to (status, date) for status-first queries
DROP INDEX "wordle_games_date_status_idx";--> statement-breakpoint
-- allow-destructive-migration: reorder composite index to (enabled, isAnswer) for enabled-first queries
DROP INDEX "wordle_words_answer_enabled_idx";--> statement-breakpoint
ALTER TABLE "limits" ADD PRIMARY KEY ("name");--> statement-breakpoint
ALTER TABLE "likes" ADD CONSTRAINT "likes_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "public"."records"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "record_ratings" ADD CONSTRAINT "record_ratings_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "public"."records"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "cocktail_bar_items_ingredientId_idx" ON "cocktail_bar_items" USING btree ("ingredientId");--> statement-breakpoint
CREATE INDEX "cocktail_recipe_items_ingredientId_idx" ON "cocktail_recipe_items" USING btree ("ingredientId");--> statement-breakpoint
CREATE UNIQUE INDEX "cocktail_recipe_items_cocktailId_position_key" ON "cocktail_recipe_items" USING btree ("cocktailId","position");--> statement-breakpoint
CREATE INDEX "record_ratings_userId_updatedAt_idx" ON "record_ratings" USING btree ("userId","updatedAt");--> statement-breakpoint
CREATE INDEX "records_title_lower_idx" ON "records" USING btree (lower("title" COLLATE "pg_c_utf8"));--> statement-breakpoint
CREATE INDEX "records_type_status_idx" ON "records" USING btree ("type","status");--> statement-breakpoint
CREATE UNIQUE INDEX "users_login_lower_key" ON "users" USING btree (lower("login" COLLATE "pg_c_utf8"));--> statement-breakpoint
CREATE INDEX "wordle_games_status_date_idx" ON "wordle_games" USING btree ("status","date");--> statement-breakpoint
CREATE INDEX "wordle_words_enabled_isAnswer_idx" ON "wordle_words" USING btree ("enabled","isAnswer");
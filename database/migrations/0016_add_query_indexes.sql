DROP INDEX "users_id_key";--> statement-breakpoint
DROP INDEX "wordle_games_status_date_idx";--> statement-breakpoint
CREATE INDEX "likes_recordId_idx" ON "likes" USING btree ("recordId");--> statement-breakpoint
CREATE INDEX "records_type_genre_status_idx" ON "records" USING btree ("type","genre","status");--> statement-breakpoint
CREATE INDEX "records_link_genre_idx" ON "records" USING btree ("link","genre");--> statement-breakpoint
CREATE INDEX "suggestion_ownerships_userId_idx" ON "suggestion_ownerships" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "users_login_lower_idx" ON "users" USING btree (lower("login"));--> statement-breakpoint
CREATE INDEX "wordle_games_date_status_idx" ON "wordle_games" USING btree ("date","status");
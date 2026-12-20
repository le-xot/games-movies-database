-- allow-destructive-migration: rebuild users_login_lower_idx with COLLATE "pg_c_utf8" for Cyrillic case-insensitive lookup under C locale
DROP INDEX "users_login_lower_idx";--> statement-breakpoint
CREATE INDEX "users_login_lower_idx" ON "users" USING btree (lower("login" COLLATE "pg_c_utf8"));

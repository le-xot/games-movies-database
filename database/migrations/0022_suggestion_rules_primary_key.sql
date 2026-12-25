-- allow-destructive-migration: replace redundant unique index with primary key on suggestion_rules.genre
DROP INDEX "suggestion_rules_genre_key";--> statement-breakpoint
ALTER TABLE "suggestion_rules" ADD PRIMARY KEY ("genre");
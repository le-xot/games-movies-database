-- allow-destructive-migration: remove poe2 feature
DROP TABLE "poe2_events" CASCADE;--> statement-breakpoint
-- allow-destructive-migration: remove poe2 feature
DROP TABLE "poe2_profile" CASCADE;--> statement-breakpoint
-- allow-destructive-migration: remove poe2 feature
DROP TYPE "public"."poe2_event_type";

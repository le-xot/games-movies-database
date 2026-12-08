CREATE TYPE "public"."poe2_event_type" AS ENUM('ZONE_ENTER', 'LEVEL_UP', 'DEATH');--> statement-breakpoint
CREATE TABLE "poe2_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"type" "poe2_event_type" NOT NULL,
	"occurredAt" timestamp(3) NOT NULL,
	"characterName" text,
	"characterClass" text,
	"level" integer,
	"zoneName" text,
	"zoneId" text,
	"areaLevel" integer,
	"act" integer,
	"fingerprint" text NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "poe2_profile" (
	"id" text PRIMARY KEY NOT NULL,
	"leagueName" text DEFAULT 'Conquerors of Wraeclast (1.0)' NOT NULL,
	"releaseAt" timestamp(3) NOT NULL,
	"characterName" text DEFAULT '' NOT NULL,
	"characterClass" text DEFAULT '' NOT NULL,
	"ascendancy" text DEFAULT '' NOT NULL,
	"buildName" text DEFAULT '' NOT NULL,
	"buildUrl" text,
	"poeNinjaUrl" text,
	"note" text,
	"currentLevel" integer DEFAULT 0 NOT NULL,
	"currentZone" text,
	"currentZoneId" text,
	"currentAreaLevel" integer,
	"lastEventAt" timestamp(3),
	"updatedAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "poe2_events_fingerprint_key" ON "poe2_events" USING btree ("fingerprint");--> statement-breakpoint
CREATE INDEX "poe2_events_type_occurred_idx" ON "poe2_events" USING btree ("type","occurredAt");--> statement-breakpoint
CREATE INDEX "poe2_events_occurred_idx" ON "poe2_events" USING btree ("occurredAt");
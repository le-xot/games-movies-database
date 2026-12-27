CREATE TABLE "print_covers" (
	"id" text PRIMARY KEY NOT NULL,
	"printId" text NOT NULL,
	"storageKey" text NOT NULL,
	"sortOrder" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "print_files" (
	"id" text PRIMARY KEY NOT NULL,
	"printId" text NOT NULL,
	"storageKey" text NOT NULL,
	"fileName" text NOT NULL,
	"ext" text NOT NULL,
	"sizeBytes" integer NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "print_folders" (
	"id" text PRIMARY KEY NOT NULL,
	"parentId" text,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"sortOrder" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updatedAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prints" (
	"id" text PRIMARY KEY NOT NULL,
	"folderId" text,
	"title" text NOT NULL,
	"description" text,
	"sourceUrl" text,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updatedAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
ALTER TABLE "print_covers" ADD CONSTRAINT "print_covers_printId_prints_id_fk" FOREIGN KEY ("printId") REFERENCES "public"."prints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_files" ADD CONSTRAINT "print_files_printId_prints_id_fk" FOREIGN KEY ("printId") REFERENCES "public"."prints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_folders" ADD CONSTRAINT "print_folders_parentId_print_folders_id_fk" FOREIGN KEY ("parentId") REFERENCES "public"."print_folders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prints" ADD CONSTRAINT "prints_folderId_print_folders_id_fk" FOREIGN KEY ("folderId") REFERENCES "public"."print_folders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "print_covers_print_id_sort_order_idx" ON "print_covers" USING btree ("printId","sortOrder");--> statement-breakpoint
CREATE UNIQUE INDEX "print_covers_storage_key_key" ON "print_covers" USING btree ("storageKey");--> statement-breakpoint
CREATE INDEX "print_files_print_id_created_at_idx" ON "print_files" USING btree ("printId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "print_files_storage_key_key" ON "print_files" USING btree ("storageKey");--> statement-breakpoint
CREATE INDEX "print_folders_parent_id_idx" ON "print_folders" USING btree ("parentId");--> statement-breakpoint
CREATE UNIQUE INDEX "print_folders_root_slug_key" ON "print_folders" USING btree ("slug") WHERE "print_folders"."parentId" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "print_folders_parent_slug_key" ON "print_folders" USING btree ("parentId","slug") WHERE "print_folders"."parentId" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "prints_folder_id_idx" ON "prints" USING btree ("folderId");--> statement-breakpoint
CREATE INDEX "prints_created_at_idx" ON "prints" USING btree ("createdAt");--> statement-breakpoint
CREATE INDEX "prints_title_lower_idx" ON "prints" USING btree (lower("title" COLLATE "pg_c_utf8"));
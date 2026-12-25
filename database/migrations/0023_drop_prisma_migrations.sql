-- allow-destructive-migration: remove legacy Prisma migrations tracking table
DROP TABLE IF EXISTS "_prisma_migrations";

-- =============================================================================
-- Personal archive on the phone: a reporter's My Reports and a technician's
-- History can each be tidied by that person, separately from the GSO's archive.
--
-- Safe to run more than once. No existing rows are changed or deleted:
-- everything starts not archived.
-- Apply with:   npm run db:personal-archive
--
-- Adds to "Report":         "reporterArchivedAt", "reporterUnarchivedAt"
-- Adds to "JobAssignment":  "techArchivedAt", "techUnarchivedAt"
-- The DDL is exactly what Prisma generates for prisma/schema.prisma.
-- =============================================================================

BEGIN;

ALTER TABLE "Report" ADD COLUMN IF NOT EXISTS "reporterArchivedAt" TIMESTAMP(3);
ALTER TABLE "Report" ADD COLUMN IF NOT EXISTS "reporterUnarchivedAt" TIMESTAMP(3);
ALTER TABLE "JobAssignment" ADD COLUMN IF NOT EXISTS "techArchivedAt" TIMESTAMP(3);
ALTER TABLE "JobAssignment" ADD COLUMN IF NOT EXISTS "techUnarchivedAt" TIMESTAMP(3);

COMMIT;

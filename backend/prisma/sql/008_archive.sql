-- =============================================================================
-- Archive: finished reports (and their job order and form) leave the everyday
-- lists, by hand or automatically some days after closing.
--
-- Safe to run more than once. No existing rows are changed or deleted: every
-- report starts not archived.
-- Apply with:   npm run db:archive
--
-- Adds to "Report":
--   "archivedAt"    when it was archived (empty = not archived)
--   "archivedById"  the coordinator who archived it (empty = automatically)
--   "unarchivedAt"  when it was last restored (restarts the automatic countdown)
-- The DDL is exactly what Prisma generates for prisma/schema.prisma.
-- =============================================================================

BEGIN;

ALTER TABLE "Report" ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3);
ALTER TABLE "Report" ADD COLUMN IF NOT EXISTS "archivedById" TEXT;
ALTER TABLE "Report" ADD COLUMN IF NOT EXISTS "unarchivedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "Report_archivedAt_idx" ON "Report"("archivedAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Report_archivedById_fkey') THEN
    ALTER TABLE "Report" ADD CONSTRAINT "Report_archivedById_fkey"
      FOREIGN KEY ("archivedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

COMMIT;

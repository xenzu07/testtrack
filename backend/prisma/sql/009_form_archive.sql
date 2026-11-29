-- =============================================================================
-- Form archive: accepted Job Order Forms leave the Forms list, by hand or
-- automatically some days after acceptance.
--
-- Safe to run more than once. No existing rows are changed or deleted: every
-- form starts not archived.
-- Apply with:   npm run db:form-archive
--
-- Adds to "JobOrderForm":
--   "archivedAt"    when it was archived (empty = not archived)
--   "archivedById"  the coordinator who archived it (empty = automatically)
--   "unarchivedAt"  when it was last restored (restarts the automatic countdown)
-- The DDL is exactly what Prisma generates for prisma/schema.prisma.
-- =============================================================================

BEGIN;

ALTER TABLE "JobOrderForm" ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3);
ALTER TABLE "JobOrderForm" ADD COLUMN IF NOT EXISTS "archivedById" TEXT;
ALTER TABLE "JobOrderForm" ADD COLUMN IF NOT EXISTS "unarchivedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "JobOrderForm_archivedAt_idx" ON "JobOrderForm"("archivedAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'JobOrderForm_archivedById_fkey') THEN
    ALTER TABLE "JobOrderForm" ADD CONSTRAINT "JobOrderForm_archivedById_fkey"
      FOREIGN KEY ("archivedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

COMMIT;

-- =============================================================================
-- Student number: students' 9-digit CvSU student number (e.g. 202410231),
-- entered by the Super Admin when adding or editing a student account.
--
-- Safe to run more than once. No existing rows are changed or deleted.
-- Apply with:   npm run db:student-number
-- The DDL is exactly what Prisma generates for prisma/schema.prisma.
-- =============================================================================

BEGIN;

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "studentNumber" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "User_studentNumber_key" ON "User"("studentNumber");

COMMIT;

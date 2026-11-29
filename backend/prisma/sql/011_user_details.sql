-- =============================================================================
-- Reporter details: department or office and contact number, asked when a
-- reporter first signs in; they fill in the Job Order Form.
--
-- Safe to run more than once. No existing rows are changed or deleted.
-- Apply with:   npm run db:user-details
-- The DDL is exactly what Prisma generates for prisma/schema.prisma.
-- =============================================================================

BEGIN;

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "department" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "contactNumber" TEXT;

COMMIT;

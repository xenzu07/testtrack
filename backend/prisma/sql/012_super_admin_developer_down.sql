-- =============================================================================
-- Rolls back 012_super_admin_developer.sql.
--
-- Super Admin and Developer accounts must be moved to another role (or the
-- roll back stops with an error), because PostgreSQL cannot drop an enum value
-- that is in use. The audit log, feature flags and settings are deleted.
-- Apply with:   npm run db:super-admin:down
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "User" WHERE role::text IN ('SUPER_ADMIN', 'DEVELOPER')) THEN
    RAISE EXCEPTION 'Move Super Admin and Developer accounts to another role first';
  END IF;
END $$;

DROP TABLE IF EXISTS "AuditLog";
DROP FUNCTION IF EXISTS audit_log_append_only();
DROP TABLE IF EXISTS "FeatureFlag";
DROP TABLE IF EXISTS "SystemSetting";
ALTER TABLE "User" DROP COLUMN IF EXISTS "isTestAccount";
ALTER TABLE "User" DROP COLUMN IF EXISTS "mustChangePassword";

-- recreate the Role type without the two values
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
             WHERE t.typname = 'Role' AND e.enumlabel IN ('SUPER_ADMIN', 'DEVELOPER')) THEN
    ALTER TYPE "Role" RENAME TO "Role_old";
    CREATE TYPE "Role" AS ENUM ('REPORTER', 'TECHNICIAN', 'COORDINATOR', 'ADMIN');
    ALTER TABLE "User" ALTER COLUMN "role" TYPE "Role" USING ("role"::text::"Role");
    DROP TYPE "Role_old";
  END IF;
END $$;

COMMIT;

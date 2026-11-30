-- Job Order Forms can be declined by the GSO (instead of returned for changes).
-- Additive: the old RETURNED value stays so older rows and the older API keep working.
-- Run once: npm run db:form-declined
ALTER TYPE "FormStatus" ADD VALUE IF NOT EXISTS 'DECLINED';

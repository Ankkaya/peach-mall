-- Upgrade legacy semantic logs to the mandatory archive/restore identity.
-- Values are deterministic per source table and primary key, unique within
-- each table, and restricted to the application EVENT_ID alphabet.
UPDATE "OperationLog"
SET "eventId" = 'legacy:operation:' || "id"::text
WHERE "eventId" IS NULL;

UPDATE "LoginLog"
SET "eventId" = 'legacy:login:' || "id"::text
WHERE "eventId" IS NULL;

UPDATE "PlatformOperationLog"
SET "eventId" = 'legacy:platform-operation:' || "id"::text
WHERE "eventId" IS NULL;

ALTER TABLE "OperationLog" ALTER COLUMN "eventId" SET NOT NULL;
ALTER TABLE "LoginLog" ALTER COLUMN "eventId" SET NOT NULL;
ALTER TABLE "PlatformOperationLog" ALTER COLUMN "eventId" SET NOT NULL;

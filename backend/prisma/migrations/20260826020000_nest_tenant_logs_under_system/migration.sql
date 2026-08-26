-- Keep the tenant log pages grouped under System Management while preserving
-- the existing log menu ID and every tenant/role grant.
UPDATE "SystemMenu"
SET
  "parentId" = (
    SELECT "id" FROM "SystemMenu"
    WHERE "code" = 'path:/system'
  ),
  "order" = 5,
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'permission:system:log:view';

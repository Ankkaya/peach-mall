-- Align the tenant log navigation with the platform navigation while keeping
-- the existing menu IDs so tenant and role grants remain valid.
UPDATE "SystemMenu"
SET
  "name" = '日志与安全',
  "path" = '/system/logs',
  "icon" = 'material-symbols:history-rounded',
  "component" = 'views/system/logs/index',
  "redirect" = NULL,
  "permission" = 'system:log:view',
  "parentId" = NULL,
  "order" = 2,
  "hidden" = false,
  "type" = 'menu',
  "isEnabled" = true,
  "defaultGranted" = true,
  "deletedAt" = NULL,
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'permission:system:log:view';

UPDATE "SystemMenu"
SET
  "name" = '操作审计',
  "path" = '/system/logs/operations',
  "icon" = 'material-symbols:fact-check-outline',
  "component" = 'views/system/logs/operations',
  "redirect" = NULL,
  "permission" = 'system:audit:view',
  "parentId" = (
    SELECT "id" FROM "SystemMenu"
    WHERE "code" = 'permission:system:log:view'
  ),
  "order" = 1,
  "hidden" = false,
  "type" = 'menu',
  "isEnabled" = true,
  "defaultGranted" = true,
  "deletedAt" = NULL,
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'permission:system:audit:view';

UPDATE "SystemMenu"
SET
  "name" = '登录安全',
  "path" = '/system/logs/logins',
  "icon" = 'material-symbols:shield-lock-outline',
  "component" = 'views/system/logs/logins',
  "redirect" = NULL,
  "permission" = 'system:login-log:view',
  "parentId" = (
    SELECT "id" FROM "SystemMenu"
    WHERE "code" = 'permission:system:log:view'
  ),
  "order" = 2,
  "hidden" = false,
  "type" = 'menu',
  "isEnabled" = true,
  "defaultGranted" = true,
  "deletedAt" = NULL,
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'permission:system:login-log:view';

UPDATE "SystemMenu"
SET
  "parentId" = (
    SELECT "id" FROM "SystemMenu"
    WHERE "code" = 'permission:system:audit:view'
  ),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'permission:system:audit:export';

UPDATE "SystemMenu"
SET
  "parentId" = (
    SELECT "id" FROM "SystemMenu"
    WHERE "code" = 'permission:system:login-log:view'
  ),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'permission:system:login-log:export';

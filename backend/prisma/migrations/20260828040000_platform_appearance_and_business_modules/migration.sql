CREATE TABLE "PlatformSetting" (
    "id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlatformSetting_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PlatformSetting_key_key" ON "PlatformSetting"("key");
CREATE INDEX "PlatformSetting_key_idx" ON "PlatformSetting"("key");

INSERT INTO "PlatformSetting" ("key", "name", "value", "description", "updatedAt")
VALUES (
  'appearance',
  '后台基础配置',
  '{"navigationMode":"module","themeColor":"#18A058","fontSize":14,"density":"comfortable","dialogStyle":"adaptive","borderRadius":8}'::jsonb,
  '租户后台导航和视觉规范',
  CURRENT_TIMESTAMP
);

INSERT INTO "SystemMenu" (
  "code", "name", "icon", "order", "hidden", "type", "isEnabled", "defaultGranted", "createdAt", "updatedAt"
)
VALUES
  ('module:core', '基础资料', 'material-symbols:dataset-outline', 1, false, 'menu', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('module:erp', '进销存', 'material-symbols:warehouse-outline', 2, false, 'menu', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('module:mall', '商城', 'material-symbols:storefront-outline', 3, false, 'menu', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('module:system', '系统管理', 'material-symbols:settings-outline', 9, false, 'menu', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO UPDATE SET
  "name" = EXCLUDED."name",
  "icon" = EXCLUDED."icon",
  "order" = EXCLUDED."order",
  "isEnabled" = true,
  "deletedAt" = NULL,
  "updatedAt" = CURRENT_TIMESTAMP;

UPDATE "SystemMenu"
SET "parentId" = (SELECT "id" FROM "SystemMenu" WHERE "code" = 'module:core'),
    "order" = 1,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'path:/catalog';

UPDATE "SystemMenu"
SET "parentId" = (SELECT "id" FROM "SystemMenu" WHERE "code" = 'module:erp'),
    "order" = CASE "code" WHEN 'path:/supply' THEN 2 ELSE 3 END,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" IN ('path:/supply', 'path:/sales');

UPDATE "SystemMenu"
SET "parentId" = (SELECT "id" FROM "SystemMenu" WHERE "code" = 'module:mall'),
    "order" = 2,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'path:/mall-admin';

UPDATE "SystemMenu"
SET "parentId" = (SELECT "id" FROM "SystemMenu" WHERE "code" = 'module:system'),
    "name" = '后台管理',
    "order" = 1,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'path:/system';

-- 仓库和供应商属于进销存；商城客户和店铺运营能力属于商城。
UPDATE "SystemMenu"
SET "parentId" = (SELECT "id" FROM "SystemMenu" WHERE "code" = 'module:erp'),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" IN ('permission:warehouse:read', 'permission:supplier:read');

UPDATE "SystemMenu"
SET "parentId" = (SELECT "id" FROM "SystemMenu" WHERE "code" = 'module:mall'),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" IN (
  'permission:customer:read',
  'permission:banner:read',
  'permission:mall-hot-search:read'
);

INSERT INTO "SystemMenu" (
  "code", "name", "path", "icon", "component", "permission", "parentId", "order",
  "hidden", "type", "isEnabled", "defaultGranted", "createdAt", "updatedAt"
)
VALUES
  (
    'permission:erp-product:read', '进销存货品', '/erp/products', 'material-symbols:inventory-2-outline',
    'views/catalog/resource', 'erp-product:read',
    (SELECT "id" FROM "SystemMenu" WHERE "code" = 'module:erp'), 1,
    false, 'menu', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  ),
  (
    'permission:mall-product:read', '商城商品', '/mall-admin/products', 'material-symbols:storefront-outline',
    'views/catalog/resource', 'mall-product:read',
    (SELECT "id" FROM "SystemMenu" WHERE "code" = 'module:mall'), 1,
    false, 'menu', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  )
ON CONFLICT ("code") DO UPDATE SET
  "name" = EXCLUDED."name", "path" = EXCLUDED."path", "icon" = EXCLUDED."icon",
  "component" = EXCLUDED."component", "permission" = EXCLUDED."permission",
  "parentId" = EXCLUDED."parentId", "order" = EXCLUDED."order",
  "isEnabled" = true, "deletedAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP;

INSERT INTO "SystemMenu" (
  "code", "name", "permission", "parentId", "order", "hidden", "type", "isEnabled", "defaultGranted", "createdAt", "updatedAt"
)
VALUES
  ('permission:erp-product:create', '新增进销存货品', 'erp-product:create', (SELECT "id" FROM "SystemMenu" WHERE "code" = 'permission:erp-product:read'), 1, true, 'button', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('permission:erp-product:update', '编辑进销存货品', 'erp-product:update', (SELECT "id" FROM "SystemMenu" WHERE "code" = 'permission:erp-product:read'), 2, true, 'button', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('permission:erp-product:delete', '删除进销存货品', 'erp-product:delete', (SELECT "id" FROM "SystemMenu" WHERE "code" = 'permission:erp-product:read'), 3, true, 'button', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('permission:mall-product:create', '新增商城商品', 'mall-product:create', (SELECT "id" FROM "SystemMenu" WHERE "code" = 'permission:mall-product:read'), 1, true, 'button', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('permission:mall-product:update', '编辑商城商品', 'mall-product:update', (SELECT "id" FROM "SystemMenu" WHERE "code" = 'permission:mall-product:read'), 2, true, 'button', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('permission:mall-product:delete', '下架商城商品', 'mall-product:delete', (SELECT "id" FROM "SystemMenu" WHERE "code" = 'permission:mall-product:read'), 3, true, 'button', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO UPDATE SET
  "name" = EXCLUDED."name", "permission" = EXCLUDED."permission", "parentId" = EXCLUDED."parentId",
  "order" = EXCLUDED."order", "hidden" = true, "type" = 'button', "isEnabled" = true,
  "deletedAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP;

-- 从原商品能力继承进销存货品，从商城模块继承商城商品。
INSERT INTO "TenantMenuGrant" ("tenantId", "systemMenuId")
SELECT source."tenantId", target."id"
FROM "TenantMenuGrant" source
JOIN "SystemMenu" original ON original."id" = source."systemMenuId"
JOIN "SystemMenu" target
  ON target."code" = replace(original."code", 'permission:product:', 'permission:erp-product:')
WHERE original."code" LIKE 'permission:product:%'
ON CONFLICT DO NOTHING;

INSERT INTO "TenantMenuGrant" ("tenantId", "systemMenuId")
SELECT DISTINCT source."tenantId", target."id"
FROM "TenantMenuGrant" source
JOIN "SystemMenu" original ON original."id" = source."systemMenuId"
CROSS JOIN "SystemMenu" target
WHERE (original."code" = 'path:/mall-admin' OR original."parentId" = (SELECT "id" FROM "SystemMenu" WHERE "code" = 'path:/mall-admin'))
  AND target."code" LIKE 'permission:mall-product:%'
ON CONFLICT DO NOTHING;

INSERT INTO "SaasPlanMenuGrant" ("planId", "systemMenuId")
SELECT source."planId", target."id"
FROM "SaasPlanMenuGrant" source
JOIN "SystemMenu" original ON original."id" = source."systemMenuId"
JOIN "SystemMenu" target
  ON target."code" = replace(original."code", 'permission:product:', 'permission:erp-product:')
WHERE original."code" LIKE 'permission:product:%'
ON CONFLICT DO NOTHING;

INSERT INTO "SaasPlanMenuGrant" ("planId", "systemMenuId")
SELECT DISTINCT source."planId", target."id"
FROM "SaasPlanMenuGrant" source
JOIN "SystemMenu" original ON original."id" = source."systemMenuId"
CROSS JOIN "SystemMenu" target
WHERE (original."code" = 'path:/mall-admin' OR original."parentId" = (SELECT "id" FROM "SystemMenu" WHERE "code" = 'path:/mall-admin'))
  AND target."code" LIKE 'permission:mall-product:%'
ON CONFLICT DO NOTHING;

-- 按实际已授权功能递归补齐祖先节点，只开通对应模块，不把所有模块一并授予。
WITH RECURSIVE menu_ancestors AS (
  SELECT grants."tenantId", menu."parentId" AS "ancestorId"
  FROM "TenantMenuGrant" grants
  JOIN "SystemMenu" menu ON menu."id" = grants."systemMenuId"
  WHERE menu."parentId" IS NOT NULL
  UNION
  SELECT ancestors."tenantId", parent."parentId"
  FROM menu_ancestors ancestors
  JOIN "SystemMenu" parent ON parent."id" = ancestors."ancestorId"
  WHERE parent."parentId" IS NOT NULL
)
INSERT INTO "TenantMenuGrant" ("tenantId", "systemMenuId")
SELECT "tenantId", "ancestorId" FROM menu_ancestors WHERE "ancestorId" IS NOT NULL
ON CONFLICT DO NOTHING;

WITH RECURSIVE menu_ancestors AS (
  SELECT grants."planId", menu."parentId" AS "ancestorId"
  FROM "SaasPlanMenuGrant" grants
  JOIN "SystemMenu" menu ON menu."id" = grants."systemMenuId"
  WHERE menu."parentId" IS NOT NULL
  UNION
  SELECT ancestors."planId", parent."parentId"
  FROM menu_ancestors ancestors
  JOIN "SystemMenu" parent ON parent."id" = ancestors."ancestorId"
  WHERE parent."parentId" IS NOT NULL
)
INSERT INTO "SaasPlanMenuGrant" ("planId", "systemMenuId")
SELECT "planId", "ancestorId" FROM menu_ancestors WHERE "ancestorId" IS NOT NULL
ON CONFLICT DO NOTHING;

-- 角色层同步继承，保持迁移前已有商品操作人员可继续工作。
INSERT INTO "RoleMenuGrant" ("tenantId", "roleId", "systemMenuId")
SELECT source."tenantId", source."roleId", target."id"
FROM "RoleMenuGrant" source
JOIN "SystemMenu" original ON original."id" = source."systemMenuId"
JOIN "SystemMenu" target
  ON target."code" = replace(original."code", 'permission:product:', 'permission:erp-product:')
WHERE original."code" LIKE 'permission:product:%'
  AND EXISTS (
    SELECT 1 FROM "TenantMenuGrant" ceiling
    WHERE ceiling."tenantId" = source."tenantId" AND ceiling."systemMenuId" = target."id"
  )
ON CONFLICT DO NOTHING;

-- 已有商城权限且具备对应商品主数据操作权的角色，继承同级商城商品权限。
INSERT INTO "RoleMenuGrant" ("tenantId", "roleId", "systemMenuId")
SELECT DISTINCT source."tenantId", source."roleId", target."id"
FROM "RoleMenuGrant" source
JOIN "SystemMenu" original ON original."id" = source."systemMenuId"
JOIN "SystemMenu" target
  ON target."code" = replace(original."code", 'permission:product:', 'permission:mall-product:')
WHERE original."code" LIKE 'permission:product:%'
  AND EXISTS (
    SELECT 1
    FROM "RoleMenuGrant" mall_grant
    JOIN "SystemMenu" mall_menu ON mall_menu."id" = mall_grant."systemMenuId"
    WHERE mall_grant."tenantId" = source."tenantId"
      AND mall_grant."roleId" = source."roleId"
      AND (
        mall_menu."code" = 'path:/mall-admin'
        OR mall_menu."parentId" = (SELECT "id" FROM "SystemMenu" WHERE "code" = 'path:/mall-admin')
      )
  )
  AND EXISTS (
    SELECT 1 FROM "TenantMenuGrant" ceiling
    WHERE ceiling."tenantId" = source."tenantId" AND ceiling."systemMenuId" = target."id"
  )
ON CONFLICT DO NOTHING;

WITH RECURSIVE menu_ancestors AS (
  SELECT grants."tenantId", grants."roleId", menu."parentId" AS "ancestorId"
  FROM "RoleMenuGrant" grants
  JOIN "SystemMenu" menu ON menu."id" = grants."systemMenuId"
  WHERE menu."parentId" IS NOT NULL
  UNION
  SELECT ancestors."tenantId", ancestors."roleId", parent."parentId"
  FROM menu_ancestors ancestors
  JOIN "SystemMenu" parent ON parent."id" = ancestors."ancestorId"
  WHERE parent."parentId" IS NOT NULL
)
INSERT INTO "RoleMenuGrant" ("tenantId", "roleId", "systemMenuId")
SELECT ancestors."tenantId", ancestors."roleId", ancestors."ancestorId"
FROM menu_ancestors ancestors
WHERE ancestors."ancestorId" IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM "TenantMenuGrant" ceiling
    WHERE ceiling."tenantId" = ancestors."tenantId"
      AND ceiling."systemMenuId" = ancestors."ancestorId"
  )
ON CONFLICT DO NOTHING;

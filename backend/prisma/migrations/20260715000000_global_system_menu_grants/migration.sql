-- Introduce one global menu catalog and explicit tenant/role grants.
CREATE TABLE "SystemMenu" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "path" TEXT,
    "icon" TEXT,
    "component" TEXT,
    "redirect" TEXT,
    "permission" TEXT,
    "parentId" INTEGER,
    "order" INTEGER NOT NULL DEFAULT 0,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "type" TEXT NOT NULL DEFAULT 'menu',
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "defaultGranted" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "SystemMenu_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TenantMenuGrant" (
    "tenantId" INTEGER NOT NULL,
    "systemMenuId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TenantMenuGrant_pkey" PRIMARY KEY ("tenantId", "systemMenuId")
);

CREATE TABLE "RoleMenuGrant" (
    "tenantId" INTEGER NOT NULL,
    "roleId" INTEGER NOT NULL,
    "systemMenuId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoleMenuGrant_pkey" PRIMARY KEY ("tenantId", "roleId", "systemMenuId")
);

CREATE UNIQUE INDEX "SystemMenu_code_key" ON "SystemMenu"("code");
CREATE INDEX "SystemMenu_parentId_idx" ON "SystemMenu"("parentId");
CREATE INDEX "SystemMenu_permission_idx" ON "SystemMenu"("permission");
CREATE INDEX "SystemMenu_deletedAt_idx" ON "SystemMenu"("deletedAt");
CREATE INDEX "SystemMenu_isEnabled_idx" ON "SystemMenu"("isEnabled");
CREATE INDEX "SystemMenu_defaultGranted_idx" ON "SystemMenu"("defaultGranted");
CREATE INDEX "TenantMenuGrant_systemMenuId_idx" ON "TenantMenuGrant"("systemMenuId");
CREATE INDEX "RoleMenuGrant_roleId_idx" ON "RoleMenuGrant"("roleId");
CREATE INDEX "RoleMenuGrant_systemMenuId_idx" ON "RoleMenuGrant"("systemMenuId");

ALTER TABLE "SystemMenu"
  ADD CONSTRAINT "SystemMenu_parentId_fkey"
  FOREIGN KEY ("parentId") REFERENCES "SystemMenu"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TenantMenuGrant"
  ADD CONSTRAINT "TenantMenuGrant_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TenantMenuGrant"
  ADD CONSTRAINT "TenantMenuGrant_systemMenuId_fkey"
  FOREIGN KEY ("systemMenuId") REFERENCES "SystemMenu"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RoleMenuGrant"
  ADD CONSTRAINT "RoleMenuGrant_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RoleMenuGrant"
  ADD CONSTRAINT "RoleMenuGrant_roleId_fkey"
  FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RoleMenuGrant"
  ADD CONSTRAINT "RoleMenuGrant_systemMenuId_fkey"
  FOREIGN KEY ("systemMenuId") REFERENCES "SystemMenu"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Tenant 1 was the legacy platform catalog. Converge every tenant onto it.
INSERT INTO "SystemMenu" (
  "code", "name", "path", "icon", "component", "redirect", "permission",
  "order", "hidden", "type", "isEnabled", "defaultGranted", "createdAt", "updatedAt"
)
SELECT
  CASE
    WHEN source."permission" IS NOT NULL AND source."permission" <> ''
      THEN 'permission:' || source."permission"
    WHEN source."path" IS NOT NULL AND source."path" <> ''
      THEN 'path:' || source."path"
    ELSE 'legacy:' || source."id"::text
  END,
  source."name", source."path", source."icon", source."component", source."redirect",
  source."permission", source."order", source."hidden", source."type", true, true,
  source."createdAt", source."updatedAt"
FROM "Menu" source
WHERE source."tenantId" = 1 AND source."deletedAt" IS NULL
ON CONFLICT ("code") DO NOTHING;

UPDATE "SystemMenu" target
SET "parentId" = parent_target."id"
FROM "Menu" source
JOIN "Menu" parent_source ON parent_source."id" = source."parentId"
JOIN "SystemMenu" parent_target ON parent_target."code" = CASE
  WHEN parent_source."permission" IS NOT NULL AND parent_source."permission" <> ''
    THEN 'permission:' || parent_source."permission"
  WHEN parent_source."path" IS NOT NULL AND parent_source."path" <> ''
    THEN 'path:' || parent_source."path"
  ELSE 'legacy:' || parent_source."id"::text
END
WHERE source."tenantId" = 1
  AND target."code" = CASE
    WHEN source."permission" IS NOT NULL AND source."permission" <> ''
      THEN 'permission:' || source."permission"
    WHEN source."path" IS NOT NULL AND source."path" <> ''
      THEN 'path:' || source."path"
    ELSE 'legacy:' || source."id"::text
  END;

INSERT INTO "TenantMenuGrant" ("tenantId", "systemMenuId")
SELECT DISTINCT source."tenantId", target."id"
FROM "Menu" source
JOIN "SystemMenu" target ON target."code" = CASE
  WHEN source."permission" IS NOT NULL AND source."permission" <> ''
    THEN 'permission:' || source."permission"
  WHEN source."path" IS NOT NULL AND source."path" <> ''
    THEN 'path:' || source."path"
  ELSE 'legacy:' || source."id"::text
END
JOIN "Tenant" tenant ON tenant."id" = source."tenantId" AND tenant."deletedAt" IS NULL
WHERE source."deletedAt" IS NULL AND source."isTenantGranted" = true
ON CONFLICT DO NOTHING;

INSERT INTO "RoleMenuGrant" ("tenantId", "roleId", "systemMenuId")
SELECT DISTINCT role."tenantId", role."id", target."id"
FROM "_RoleMenus" legacy_grant
JOIN "Menu" source ON source."id" = legacy_grant."A"
JOIN "Role" role ON role."id" = legacy_grant."B" AND role."tenantId" = source."tenantId"
JOIN "SystemMenu" target ON target."code" = CASE
  WHEN source."permission" IS NOT NULL AND source."permission" <> ''
    THEN 'permission:' || source."permission"
  WHEN source."path" IS NOT NULL AND source."path" <> ''
    THEN 'path:' || source."path"
  ELSE 'legacy:' || source."id"::text
END
JOIN "TenantMenuGrant" tenant_grant
  ON tenant_grant."tenantId" = role."tenantId"
 AND tenant_grant."systemMenuId" = target."id"
WHERE source."deletedAt" IS NULL AND role."deletedAt" IS NULL
ON CONFLICT DO NOTHING;

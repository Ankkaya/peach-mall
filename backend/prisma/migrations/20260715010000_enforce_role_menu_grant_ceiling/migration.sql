-- Enforce that a role grant belongs to the same tenant as the role and is
-- always a subset of the tenant's feature ceiling.
CREATE UNIQUE INDEX IF NOT EXISTS "Role_tenantId_id_key"
  ON "Role"("tenantId", "id");

ALTER TABLE "RoleMenuGrant"
  DROP CONSTRAINT IF EXISTS "RoleMenuGrant_roleId_fkey";

ALTER TABLE "RoleMenuGrant"
  ADD CONSTRAINT "RoleMenuGrant_tenantId_roleId_fkey"
  FOREIGN KEY ("tenantId", "roleId")
  REFERENCES "Role"("tenantId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RoleMenuGrant"
  ADD CONSTRAINT "RoleMenuGrant_tenantId_systemMenuId_fkey"
  FOREIGN KEY ("tenantId", "systemMenuId")
  REFERENCES "TenantMenuGrant"("tenantId", "systemMenuId")
  ON DELETE CASCADE ON UPDATE CASCADE;

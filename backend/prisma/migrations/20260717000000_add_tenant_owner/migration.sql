ALTER TABLE "Tenant" ADD COLUMN "ownerUserId" INTEGER;

UPDATE "Tenant" tenant
SET "ownerUserId" = COALESCE(
  (SELECT app_user."id" FROM "User" app_user
   JOIN "_UserRoles" user_role ON user_role."B" = app_user."id"
   JOIN "Role" role ON role."id" = user_role."A"
   WHERE app_user."tenantId" = tenant."id" AND app_user."deletedAt" IS NULL
     AND role."tenantId" = tenant."id" AND role."code" = 'admin' AND role."deletedAt" IS NULL
   ORDER BY app_user."createdAt", app_user."id" LIMIT 1),
  (SELECT app_user."id" FROM "User" app_user
   WHERE app_user."tenantId" = tenant."id" AND app_user."deletedAt" IS NULL
   ORDER BY app_user."createdAt", app_user."id" LIMIT 1)
);

CREATE UNIQUE INDEX "Tenant_ownerUserId_key" ON "Tenant"("ownerUserId");
CREATE UNIQUE INDEX "Tenant_id_ownerUserId_key" ON "Tenant"("id", "ownerUserId");
CREATE UNIQUE INDEX "User_tenantId_id_key" ON "User"("tenantId", "id");
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_id_ownerUserId_fkey"
  FOREIGN KEY ("id", "ownerUserId") REFERENCES "User"("tenantId", "id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;

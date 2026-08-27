ALTER TABLE "MallRechargePackage"
  ADD COLUMN "tag" TEXT,
  ADD COLUMN "description" TEXT,
  ADD COLUMN "remark" TEXT;

ALTER TABLE "MallRechargeActivity"
  ADD COLUMN "tag" TEXT,
  ADD COLUMN "description" TEXT,
  ADD COLUMN "firstRechargeOnly" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "remark" TEXT;

CREATE TABLE "MallRechargePackageActivity" (
  "id" SERIAL NOT NULL,
  "tenantId" INTEGER NOT NULL,
  "packageId" INTEGER NOT NULL,
  "activityId" INTEGER NOT NULL,
  "sort" INTEGER NOT NULL DEFAULT 0,
  "isEnabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MallRechargePackageActivity_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MallRechargePackageActivity_tenantId_id_key"
  ON "MallRechargePackageActivity"("tenantId", "id");
CREATE UNIQUE INDEX "MallRechargePackageActivity_tenantId_packageId_activityId_key"
  ON "MallRechargePackageActivity"("tenantId", "packageId", "activityId");
CREATE INDEX "MallRechargePackageActivity_tenantId_idx"
  ON "MallRechargePackageActivity"("tenantId");
CREATE INDEX "MallRechargePackageActivity_tenantId_packageId_isEnabled_sort_idx"
  ON "MallRechargePackageActivity"("tenantId", "packageId", "isEnabled", "sort");
CREATE INDEX "MallRechargePackageActivity_tenantId_activityId_idx"
  ON "MallRechargePackageActivity"("tenantId", "activityId");

ALTER TABLE "MallRechargePackageActivity"
  ADD CONSTRAINT "MallRechargePackageActivity_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MallRechargePackageActivity"
  ADD CONSTRAINT "MallRechargePackageActivity_tenantId_packageId_fkey"
  FOREIGN KEY ("tenantId", "packageId") REFERENCES "MallRechargePackage"("tenantId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MallRechargePackageActivity"
  ADD CONSTRAINT "MallRechargePackageActivity_tenantId_activityId_fkey"
  FOREIGN KEY ("tenantId", "activityId") REFERENCES "MallRechargeActivity"("tenantId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Add idempotency/callback identifiers without assuming an empty database.
ALTER TABLE "BalanceLog" ADD COLUMN "operationKey" TEXT;
UPDATE "BalanceLog" SET "operationKey" = 'legacy-balance-log:' || "id" WHERE "operationKey" IS NULL;
ALTER TABLE "BalanceLog" ALTER COLUMN "operationKey" SET NOT NULL;
CREATE UNIQUE INDEX "BalanceLog_tenantId_operationKey_key" ON "BalanceLog"("tenantId", "operationKey");

ALTER TABLE "BalanceRechargeOrder" ADD COLUMN "callbackToken" TEXT;
UPDATE "BalanceRechargeOrder" SET "callbackToken" = md5('legacy-balance-recharge:' || "id") WHERE "callbackToken" IS NULL;
ALTER TABLE "BalanceRechargeOrder" ALTER COLUMN "callbackToken" SET NOT NULL;
CREATE UNIQUE INDEX "BalanceRechargeOrder_callbackToken_key" ON "BalanceRechargeOrder"("callbackToken");

DROP INDEX IF EXISTS "CouponReceive_tenantId_couponId_customerId_key";
CREATE INDEX IF NOT EXISTS "CouponReceive_tenantId_couponId_customerId_idx" ON "CouponReceive"("tenantId", "couponId", "customerId");

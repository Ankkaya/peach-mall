ALTER TABLE "Payment" ADD COLUMN "prepayId" TEXT;
ALTER TABLE "Payment" ADD COLUMN "tradeType" TEXT;
ALTER TABLE "BalanceRechargeOrder" ADD COLUMN "prepayId" TEXT;
ALTER TABLE "Payment" ALTER COLUMN "createdBy" DROP NOT NULL;
ALTER TABLE "PaymentRefund" ALTER COLUMN "createdBy" DROP NOT NULL;
ALTER TABLE "BalanceRechargeOrder" ADD CONSTRAINT "BalanceRechargeOrder_tenantId_packageId_fkey" FOREIGN KEY ("tenantId", "packageId") REFERENCES "MallRechargePackage"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BalanceRechargeOrder" ADD CONSTRAINT "BalanceRechargeOrder_tenantId_activityId_fkey" FOREIGN KEY ("tenantId", "activityId") REFERENCES "MallRechargeActivity"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

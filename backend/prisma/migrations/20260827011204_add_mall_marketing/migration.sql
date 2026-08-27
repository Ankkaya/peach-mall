-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'HIDDEN');

-- CreateEnum
CREATE TYPE "CouponType" AS ENUM ('CASH', 'DISCOUNT', 'INSTANT_REDUCTION');

-- CreateEnum
CREATE TYPE "CouponReceiveStatus" AS ENUM ('UNUSED', 'USED', 'EXPIRED', 'INVALID');

-- CreateEnum
CREATE TYPE "CouponExchangeCodeStatus" AS ENUM ('UNUSED', 'USED', 'EXPIRED', 'DISABLED');

-- CreateEnum
CREATE TYPE "BalanceAccountStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "BalanceLogType" AS ENUM ('RECHARGE', 'CONSUME', 'REFUND', 'ADJUST_INCREASE', 'ADJUST_DECREASE');

-- DropForeignKey
ALTER TABLE "Adjustment" DROP CONSTRAINT "Adjustment_createdBy_tenant_fkey";

-- DropForeignKey
ALTER TABLE "InventoryLog" DROP CONSTRAINT "InventoryLog_createdBy_tenant_fkey";

-- DropForeignKey
ALTER TABLE "Order" DROP CONSTRAINT "Order_createdBy_tenant_fkey";

-- DropForeignKey
ALTER TABLE "Payment" DROP CONSTRAINT "Payment_createdBy_tenant_fkey";

-- DropForeignKey
ALTER TABLE "PaymentRefund" DROP CONSTRAINT "PaymentRefund_createdBy_tenant_fkey";

-- DropForeignKey
ALTER TABLE "Purchase" DROP CONSTRAINT "Purchase_createdBy_tenant_fkey";

-- DropForeignKey
ALTER TABLE "PurchaseReceipt" DROP CONSTRAINT "PurchaseReceipt_createdBy_tenant_fkey";

-- DropForeignKey
ALTER TABLE "PurchaseReturn" DROP CONSTRAINT "PurchaseReturn_createdBy_tenant_fkey";

-- DropForeignKey
ALTER TABLE "SaleReturn" DROP CONSTRAINT "SaleReturn_createdBy_tenant_fkey";

-- DropForeignKey
ALTER TABLE "Shipment" DROP CONSTRAINT "Shipment_createdBy_tenant_fkey";

-- DropForeignKey
ALTER TABLE "Transfer" DROP CONSTRAINT "Transfer_createdBy_tenant_fkey";

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "customerAddressId" INTEGER;

-- AlterTable
ALTER TABLE "SystemMenu" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- CreateTable
CREATE TABLE "CustomerAddress" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "customerId" INTEGER NOT NULL,
    "receiverName" TEXT NOT NULL,
    "receiverPhone" TEXT NOT NULL,
    "province" TEXT,
    "city" TEXT,
    "district" TEXT,
    "address" TEXT NOT NULL,
    "postalCode" TEXT,
    "tag" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "remark" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerAddress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Cart" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "customerId" INTEGER NOT NULL,
    "skuId" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "selected" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Cart_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Favorite" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "customerId" INTEGER NOT NULL,
    "productId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Favorite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BrowseHistory" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "customerId" INTEGER NOT NULL,
    "productId" INTEGER NOT NULL,
    "viewCount" INTEGER NOT NULL DEFAULT 1,
    "firstViewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastViewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BrowseHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Review" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "reviewNo" TEXT NOT NULL,
    "orderId" INTEGER NOT NULL,
    "orderItemId" INTEGER NOT NULL,
    "productId" INTEGER NOT NULL,
    "skuId" INTEGER NOT NULL,
    "customerId" INTEGER NOT NULL,
    "rating" INTEGER NOT NULL,
    "content" TEXT,
    "images" TEXT[],
    "isAnonymous" BOOLEAN NOT NULL DEFAULT false,
    "status" "ReviewStatus" NOT NULL DEFAULT 'PENDING',
    "replyContent" TEXT,
    "replyAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Review_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductReviewStat" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "productId" INTEGER NOT NULL,
    "totalCount" INTEGER NOT NULL DEFAULT 0,
    "goodCount" INTEGER NOT NULL DEFAULT 0,
    "mediumCount" INTEGER NOT NULL DEFAULT 0,
    "badCount" INTEGER NOT NULL DEFAULT 0,
    "withImageCount" INTEGER NOT NULL DEFAULT 0,
    "avgRating" DECIMAL(4,2) NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductReviewStat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Coupon" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "type" "CouponType" NOT NULL DEFAULT 'CASH',
    "thresholdAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "discountAmount" DECIMAL(12,2) NOT NULL,
    "discountRate" INTEGER,
    "maxDiscountAmount" DECIMAL(12,2),
    "totalCount" INTEGER,
    "perLimit" INTEGER NOT NULL DEFAULT 1,
    "receivedCount" INTEGER NOT NULL DEFAULT 0,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "claimStartTime" TIMESTAMP(3),
    "claimEndTime" TIMESTAMP(3),
    "startTime" TIMESTAMP(3) NOT NULL,
    "endTime" TIMESTAMP(3) NOT NULL,
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "description" TEXT,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Coupon_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CouponExchangeCode" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "couponId" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "status" "CouponExchangeCodeStatus" NOT NULL DEFAULT 'UNUSED',
    "customerId" INTEGER,
    "usedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CouponExchangeCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CouponReceive" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "couponId" INTEGER NOT NULL,
    "customerId" INTEGER NOT NULL,
    "orderId" INTEGER,
    "status" "CouponReceiveStatus" NOT NULL DEFAULT 'UNUSED',
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CouponReceive_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BalanceAccount" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "customerId" INTEGER NOT NULL,
    "availableBalance" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "frozenBalance" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "totalRecharged" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "totalConsumed" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "totalRefunded" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "status" "BalanceAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BalanceAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BalanceLog" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "accountId" INTEGER NOT NULL,
    "customerId" INTEGER NOT NULL,
    "type" "BalanceLogType" NOT NULL,
    "changeAmount" DECIMAL(12,2) NOT NULL,
    "balanceBefore" DECIMAL(12,2) NOT NULL,
    "balanceAfter" DECIMAL(12,2) NOT NULL,
    "bizType" TEXT,
    "bizId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BalanceLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BalanceRechargeOrder" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "rechargeNo" TEXT NOT NULL,
    "accountId" INTEGER NOT NULL,
    "customerId" INTEGER NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "bonusAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "packageId" INTEGER,
    "activityId" INTEGER,
    "method" "PaymentMethod" NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "outTradeNo" TEXT,
    "thirdTradeNo" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "BalanceRechargeOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MallRechargePackage" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "rechargeAmount" DECIMAL(12,2) NOT NULL,
    "bonusAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MallRechargePackage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MallRechargeActivity" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "bonusAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "startTime" TIMESTAMP(3),
    "endTime" TIMESTAMP(3),
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MallRechargeActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomerAddress_tenantId_customerId_idx" ON "CustomerAddress"("tenantId", "customerId");

-- CreateIndex
CREATE INDEX "CustomerAddress_tenantId_customerId_isDefault_idx" ON "CustomerAddress"("tenantId", "customerId", "isDefault");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerAddress_tenantId_id_key" ON "CustomerAddress"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Cart_tenantId_customerId_idx" ON "Cart"("tenantId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "Cart_tenantId_id_key" ON "Cart"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Cart_tenantId_customerId_skuId_key" ON "Cart"("tenantId", "customerId", "skuId");

-- CreateIndex
CREATE INDEX "Favorite_tenantId_customerId_createdAt_idx" ON "Favorite"("tenantId", "customerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Favorite_tenantId_id_key" ON "Favorite"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Favorite_tenantId_customerId_productId_key" ON "Favorite"("tenantId", "customerId", "productId");

-- CreateIndex
CREATE INDEX "BrowseHistory_tenantId_customerId_lastViewedAt_idx" ON "BrowseHistory"("tenantId", "customerId", "lastViewedAt");

-- CreateIndex
CREATE UNIQUE INDEX "BrowseHistory_tenantId_id_key" ON "BrowseHistory"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "BrowseHistory_tenantId_customerId_productId_key" ON "BrowseHistory"("tenantId", "customerId", "productId");

-- CreateIndex
CREATE INDEX "Review_tenantId_productId_status_createdAt_idx" ON "Review"("tenantId", "productId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Review_tenantId_id_key" ON "Review"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Review_tenantId_reviewNo_key" ON "Review"("tenantId", "reviewNo");

-- CreateIndex
CREATE UNIQUE INDEX "Review_tenantId_orderItemId_customerId_key" ON "Review"("tenantId", "orderItemId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductReviewStat_tenantId_id_key" ON "ProductReviewStat"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProductReviewStat_tenantId_productId_key" ON "ProductReviewStat"("tenantId", "productId");

-- CreateIndex
CREATE INDEX "Coupon_tenantId_isEnabled_sort_idx" ON "Coupon"("tenantId", "isEnabled", "sort");

-- CreateIndex
CREATE UNIQUE INDEX "Coupon_tenantId_id_key" ON "Coupon"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Coupon_tenantId_code_key" ON "Coupon"("tenantId", "code");

-- CreateIndex
CREATE INDEX "CouponExchangeCode_tenantId_customerId_idx" ON "CouponExchangeCode"("tenantId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "CouponExchangeCode_tenantId_id_key" ON "CouponExchangeCode"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CouponExchangeCode_tenantId_code_key" ON "CouponExchangeCode"("tenantId", "code");

-- CreateIndex
CREATE INDEX "CouponReceive_tenantId_customerId_status_idx" ON "CouponReceive"("tenantId", "customerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CouponReceive_tenantId_id_key" ON "CouponReceive"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CouponReceive_tenantId_couponId_customerId_key" ON "CouponReceive"("tenantId", "couponId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "BalanceAccount_tenantId_id_key" ON "BalanceAccount"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "BalanceAccount_tenantId_customerId_key" ON "BalanceAccount"("tenantId", "customerId");

-- CreateIndex
CREATE INDEX "BalanceLog_tenantId_customerId_createdAt_idx" ON "BalanceLog"("tenantId", "customerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "BalanceLog_tenantId_id_key" ON "BalanceLog"("tenantId", "id");

-- CreateIndex
CREATE INDEX "BalanceRechargeOrder_tenantId_customerId_status_idx" ON "BalanceRechargeOrder"("tenantId", "customerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "BalanceRechargeOrder_tenantId_id_key" ON "BalanceRechargeOrder"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "BalanceRechargeOrder_tenantId_rechargeNo_key" ON "BalanceRechargeOrder"("tenantId", "rechargeNo");

-- CreateIndex
CREATE INDEX "MallRechargePackage_tenantId_isEnabled_sort_idx" ON "MallRechargePackage"("tenantId", "isEnabled", "sort");

-- CreateIndex
CREATE UNIQUE INDEX "MallRechargePackage_tenantId_id_key" ON "MallRechargePackage"("tenantId", "id");

-- CreateIndex
CREATE INDEX "MallRechargeActivity_tenantId_isEnabled_sort_idx" ON "MallRechargeActivity"("tenantId", "isEnabled", "sort");

-- CreateIndex
CREATE UNIQUE INDEX "MallRechargeActivity_tenantId_id_key" ON "MallRechargeActivity"("tenantId", "id");

-- RenameForeignKey
ALTER TABLE "Category" RENAME CONSTRAINT "Category_parent_fkey" TO "Category_tenantId_parentId_fkey";

-- RenameForeignKey
ALTER TABLE "Product" RENAME CONSTRAINT "Product_brand_fkey" TO "Product_tenantId_brandId_fkey";

-- RenameForeignKey
ALTER TABLE "Product" RENAME CONSTRAINT "Product_category_fkey" TO "Product_tenantId_categoryId_fkey";

-- RenameForeignKey
ALTER TABLE "Product" RENAME CONSTRAINT "Product_unit_fkey" TO "Product_tenantId_unitId_fkey";

-- RenameForeignKey
ALTER TABLE "ProductMallInfo" RENAME CONSTRAINT "ProductMallInfo_product_fkey" TO "ProductMallInfo_tenantId_productId_fkey";

-- RenameForeignKey
ALTER TABLE "ProductMallStat" RENAME CONSTRAINT "ProductMallStat_product_fkey" TO "ProductMallStat_tenantId_productId_fkey";

-- RenameForeignKey
ALTER TABLE "ProductSku" RENAME CONSTRAINT "ProductSku_product_fkey" TO "ProductSku_tenantId_productId_fkey";

-- RenameForeignKey
ALTER TABLE "ProductSkuMallInfo" RENAME CONSTRAINT "ProductSkuMallInfo_sku_fkey" TO "ProductSkuMallInfo_tenantId_skuId_fkey";

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_tenantId_customerAddressId_fkey" FOREIGN KEY ("tenantId", "customerAddressId") REFERENCES "CustomerAddress"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerAddress" ADD CONSTRAINT "CustomerAddress_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerAddress" ADD CONSTRAINT "CustomerAddress_tenantId_customerId_fkey" FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cart" ADD CONSTRAINT "Cart_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cart" ADD CONSTRAINT "Cart_tenantId_customerId_fkey" FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cart" ADD CONSTRAINT "Cart_tenantId_skuId_fkey" FOREIGN KEY ("tenantId", "skuId") REFERENCES "ProductSku"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Favorite" ADD CONSTRAINT "Favorite_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Favorite" ADD CONSTRAINT "Favorite_tenantId_customerId_fkey" FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Favorite" ADD CONSTRAINT "Favorite_tenantId_productId_fkey" FOREIGN KEY ("tenantId", "productId") REFERENCES "Product"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrowseHistory" ADD CONSTRAINT "BrowseHistory_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrowseHistory" ADD CONSTRAINT "BrowseHistory_tenantId_customerId_fkey" FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrowseHistory" ADD CONSTRAINT "BrowseHistory_tenantId_productId_fkey" FOREIGN KEY ("tenantId", "productId") REFERENCES "Product"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_tenantId_orderId_fkey" FOREIGN KEY ("tenantId", "orderId") REFERENCES "Order"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_tenantId_orderItemId_fkey" FOREIGN KEY ("tenantId", "orderItemId") REFERENCES "OrderItem"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_tenantId_productId_fkey" FOREIGN KEY ("tenantId", "productId") REFERENCES "Product"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_tenantId_skuId_fkey" FOREIGN KEY ("tenantId", "skuId") REFERENCES "ProductSku"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_tenantId_customerId_fkey" FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductReviewStat" ADD CONSTRAINT "ProductReviewStat_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductReviewStat" ADD CONSTRAINT "ProductReviewStat_tenantId_productId_fkey" FOREIGN KEY ("tenantId", "productId") REFERENCES "Product"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponExchangeCode" ADD CONSTRAINT "CouponExchangeCode_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponExchangeCode" ADD CONSTRAINT "CouponExchangeCode_tenantId_couponId_fkey" FOREIGN KEY ("tenantId", "couponId") REFERENCES "Coupon"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponExchangeCode" ADD CONSTRAINT "CouponExchangeCode_tenantId_customerId_fkey" FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponReceive" ADD CONSTRAINT "CouponReceive_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponReceive" ADD CONSTRAINT "CouponReceive_tenantId_couponId_fkey" FOREIGN KEY ("tenantId", "couponId") REFERENCES "Coupon"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponReceive" ADD CONSTRAINT "CouponReceive_tenantId_customerId_fkey" FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponReceive" ADD CONSTRAINT "CouponReceive_tenantId_orderId_fkey" FOREIGN KEY ("tenantId", "orderId") REFERENCES "Order"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BalanceAccount" ADD CONSTRAINT "BalanceAccount_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BalanceAccount" ADD CONSTRAINT "BalanceAccount_tenantId_customerId_fkey" FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BalanceLog" ADD CONSTRAINT "BalanceLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BalanceLog" ADD CONSTRAINT "BalanceLog_tenantId_accountId_fkey" FOREIGN KEY ("tenantId", "accountId") REFERENCES "BalanceAccount"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BalanceLog" ADD CONSTRAINT "BalanceLog_tenantId_customerId_fkey" FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BalanceRechargeOrder" ADD CONSTRAINT "BalanceRechargeOrder_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BalanceRechargeOrder" ADD CONSTRAINT "BalanceRechargeOrder_tenantId_accountId_fkey" FOREIGN KEY ("tenantId", "accountId") REFERENCES "BalanceAccount"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BalanceRechargeOrder" ADD CONSTRAINT "BalanceRechargeOrder_tenantId_customerId_fkey" FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MallRechargePackage" ADD CONSTRAINT "MallRechargePackage_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MallRechargeActivity" ADD CONSTRAINT "MallRechargeActivity_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

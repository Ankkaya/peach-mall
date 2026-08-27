CREATE TYPE "PurchaseStatus" AS ENUM ('PENDING','APPROVED','PARTIAL','COMPLETED','CANCELLED');
CREATE TYPE "ReceiptStatus" AS ENUM ('PENDING','RECEIVED','CANCELLED');
CREATE TYPE "ReturnStatus" AS ENUM ('PENDING','APPROVED','COMPLETED','CANCELLED');
CREATE TYPE "InventoryType" AS ENUM ('IN_PURCHASE','IN_SALE_RETURN','IN_TRANSFER','IN_ADJUST','OUT_SALE','OUT_PURCHASE_RETURN','OUT_TRANSFER','OUT_ADJUST');
CREATE TYPE "TransferStatus" AS ENUM ('PENDING','OUT','IN','COMPLETED','CANCELLED');
CREATE TYPE "AdjustmentStatus" AS ENUM ('PENDING','APPROVED','COMPLETED','CANCELLED');

CREATE TABLE "Inventory" (
 "id" SERIAL PRIMARY KEY,"tenantId" INTEGER NOT NULL,"skuId" INTEGER NOT NULL,"warehouseId" INTEGER NOT NULL,
 "quantity" INTEGER NOT NULL DEFAULT 0,"locked" INTEGER NOT NULL DEFAULT 0,"available" INTEGER NOT NULL DEFAULT 0,
 "minStock" INTEGER NOT NULL DEFAULT 0,"maxStock" INTEGER NOT NULL DEFAULT 999999,"location" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "Inventory_non_negative_check" CHECK ("quantity">=0 AND "locked">=0 AND "available">=0 AND "minStock">=0 AND "maxStock">="minStock"),
 CONSTRAINT "Inventory_balance_check" CHECK ("available"="quantity"-"locked")
);
CREATE TABLE "InventoryLog" (
 "id" SERIAL PRIMARY KEY,"tenantId" INTEGER NOT NULL,"operationKey" TEXT NOT NULL,"type" "InventoryType" NOT NULL,
 "skuId" INTEGER NOT NULL,"warehouseId" INTEGER NOT NULL,"quantity" INTEGER NOT NULL,"before" INTEGER NOT NULL,"after" INTEGER NOT NULL,
 "unitCost" DECIMAL(12,4),"costAmount" DECIMAL(14,4),"bizType" TEXT,"bizId" INTEGER,"bizNo" TEXT,"remark" TEXT,"createdBy" INTEGER,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "InventoryLog_balance_check" CHECK ("after"="before"+"quantity" AND "before">=0 AND "after">=0)
);
CREATE TABLE "Purchase" (
 "id" SERIAL PRIMARY KEY,"tenantId" INTEGER NOT NULL,"orderNo" TEXT NOT NULL,"supplierId" INTEGER NOT NULL,"warehouseId" INTEGER NOT NULL,
 "totalAmount" DECIMAL(12,2) NOT NULL,"discount" DECIMAL(12,2) NOT NULL DEFAULT 0,"payable" DECIMAL(12,2) NOT NULL,"paid" DECIMAL(12,2) NOT NULL DEFAULT 0,
 "status" "PurchaseStatus" NOT NULL DEFAULT 'PENDING',"orderDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"deliveryDate" TIMESTAMP(3),
 "remark" TEXT,"createdBy" INTEGER NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,"deletedAt" TIMESTAMP(3),
 CONSTRAINT "Purchase_amount_check" CHECK ("totalAmount">=0 AND "discount">=0 AND "payable">=0 AND "paid">=0 AND "paid"<="payable")
);
CREATE TABLE "PurchaseItem" (
 "id" SERIAL PRIMARY KEY,"tenantId" INTEGER NOT NULL,"purchaseId" INTEGER NOT NULL,"skuId" INTEGER NOT NULL,
 "quantity" INTEGER NOT NULL,"received" INTEGER NOT NULL DEFAULT 0,"price" DECIMAL(12,2) NOT NULL,"amount" DECIMAL(12,2) NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "PurchaseItem_quantity_check" CHECK ("quantity">0 AND "received">=0 AND "received"<="quantity" AND "price">=0 AND "amount">=0)
);
CREATE TABLE "PurchaseReceipt" (
 "id" SERIAL PRIMARY KEY,"tenantId" INTEGER NOT NULL,"receiptNo" TEXT NOT NULL,"purchaseId" INTEGER NOT NULL,"warehouseId" INTEGER NOT NULL,
 "status" "ReceiptStatus" NOT NULL DEFAULT 'PENDING',"totalAmount" DECIMAL(12,2) NOT NULL,"remark" TEXT,"createdBy" INTEGER NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,"deletedAt" TIMESTAMP(3),
 CONSTRAINT "PurchaseReceipt_amount_check" CHECK ("totalAmount">=0)
);
CREATE TABLE "PurchaseReceiptItem" (
 "id" SERIAL PRIMARY KEY,"tenantId" INTEGER NOT NULL,"receiptId" INTEGER NOT NULL,"skuId" INTEGER NOT NULL,"quantity" INTEGER NOT NULL,
 "price" DECIMAL(12,2) NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "PurchaseReceiptItem_quantity_check" CHECK ("quantity">0 AND "price">=0)
);
CREATE TABLE "PurchaseReturn" (
 "id" SERIAL PRIMARY KEY,"tenantId" INTEGER NOT NULL,"returnNo" TEXT NOT NULL,"receiptId" INTEGER NOT NULL,"supplierId" INTEGER NOT NULL,"warehouseId" INTEGER NOT NULL,
 "totalAmount" DECIMAL(12,2) NOT NULL,"status" "ReturnStatus" NOT NULL DEFAULT 'PENDING',"remark" TEXT,"createdBy" INTEGER NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,"deletedAt" TIMESTAMP(3),
 CONSTRAINT "PurchaseReturn_amount_check" CHECK ("totalAmount">=0)
);
CREATE TABLE "PurchaseReturnItem" (
 "id" SERIAL PRIMARY KEY,"tenantId" INTEGER NOT NULL,"returnId" INTEGER NOT NULL,"skuId" INTEGER NOT NULL,"quantity" INTEGER NOT NULL,
 "price" DECIMAL(12,2) NOT NULL,"amount" DECIMAL(12,2) NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "PurchaseReturnItem_quantity_check" CHECK ("quantity">0 AND "price">=0 AND "amount">=0)
);
CREATE TABLE "Transfer" (
 "id" SERIAL PRIMARY KEY,"tenantId" INTEGER NOT NULL,"transferNo" TEXT NOT NULL,"fromId" INTEGER NOT NULL,"toId" INTEGER NOT NULL,
 "status" "TransferStatus" NOT NULL DEFAULT 'PENDING',"remark" TEXT,"createdBy" INTEGER NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,"deletedAt" TIMESTAMP(3),
 CONSTRAINT "Transfer_distinct_warehouse_check" CHECK ("fromId"<>"toId")
);
CREATE TABLE "TransferItem" (
 "id" SERIAL PRIMARY KEY,"tenantId" INTEGER NOT NULL,"transferId" INTEGER NOT NULL,"skuId" INTEGER NOT NULL,"quantity" INTEGER NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,CONSTRAINT "TransferItem_quantity_check" CHECK ("quantity">0)
);
CREATE TABLE "Adjustment" (
 "id" SERIAL PRIMARY KEY,"tenantId" INTEGER NOT NULL,"adjustNo" TEXT NOT NULL,"warehouseId" INTEGER NOT NULL,
 "status" "AdjustmentStatus" NOT NULL DEFAULT 'PENDING',"remark" TEXT,"createdBy" INTEGER NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,"deletedAt" TIMESTAMP(3)
);
CREATE TABLE "AdjustmentItem" (
 "id" SERIAL PRIMARY KEY,"tenantId" INTEGER NOT NULL,"adjustmentId" INTEGER NOT NULL,"skuId" INTEGER NOT NULL,
 "bookQty" INTEGER NOT NULL,"actualQty" INTEGER NOT NULL,"diffQty" INTEGER NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "AdjustmentItem_balance_check" CHECK ("bookQty">=0 AND "actualQty">=0 AND "diffQty"="actualQty"-"bookQty")
);

CREATE UNIQUE INDEX "Inventory_tenantId_id_key" ON "Inventory"("tenantId","id");
CREATE UNIQUE INDEX "Inventory_tenantId_skuId_warehouseId_key" ON "Inventory"("tenantId","skuId","warehouseId");
CREATE INDEX "Inventory_tenantId_idx" ON "Inventory"("tenantId"); CREATE INDEX "Inventory_tenantId_warehouseId_idx" ON "Inventory"("tenantId","warehouseId");
CREATE UNIQUE INDEX "InventoryLog_tenantId_id_key" ON "InventoryLog"("tenantId","id"); CREATE UNIQUE INDEX "InventoryLog_tenantId_operationKey_key" ON "InventoryLog"("tenantId","operationKey");
CREATE INDEX "InventoryLog_tenantId_idx" ON "InventoryLog"("tenantId"); CREATE INDEX "InventoryLog_tenantId_skuId_warehouseId_createdAt_idx" ON "InventoryLog"("tenantId","skuId","warehouseId","createdAt"); CREATE INDEX "InventoryLog_tenantId_bizType_bizId_idx" ON "InventoryLog"("tenantId","bizType","bizId");
CREATE UNIQUE INDEX "Purchase_tenantId_id_key" ON "Purchase"("tenantId","id"); CREATE UNIQUE INDEX "Purchase_tenantId_orderNo_key" ON "Purchase"("tenantId","orderNo");
CREATE INDEX "Purchase_tenantId_idx" ON "Purchase"("tenantId"); CREATE INDEX "Purchase_tenantId_status_idx" ON "Purchase"("tenantId","status"); CREATE INDEX "Purchase_tenantId_supplierId_idx" ON "Purchase"("tenantId","supplierId"); CREATE INDEX "Purchase_tenantId_deletedAt_idx" ON "Purchase"("tenantId","deletedAt");
CREATE UNIQUE INDEX "PurchaseItem_tenantId_id_key" ON "PurchaseItem"("tenantId","id"); CREATE INDEX "PurchaseItem_tenantId_idx" ON "PurchaseItem"("tenantId"); CREATE INDEX "PurchaseItem_tenantId_purchaseId_idx" ON "PurchaseItem"("tenantId","purchaseId"); CREATE INDEX "PurchaseItem_tenantId_skuId_idx" ON "PurchaseItem"("tenantId","skuId");
CREATE UNIQUE INDEX "PurchaseReceipt_tenantId_id_key" ON "PurchaseReceipt"("tenantId","id"); CREATE UNIQUE INDEX "PurchaseReceipt_tenantId_receiptNo_key" ON "PurchaseReceipt"("tenantId","receiptNo"); CREATE INDEX "PurchaseReceipt_tenantId_idx" ON "PurchaseReceipt"("tenantId"); CREATE INDEX "PurchaseReceipt_tenantId_purchaseId_idx" ON "PurchaseReceipt"("tenantId","purchaseId"); CREATE INDEX "PurchaseReceipt_tenantId_status_idx" ON "PurchaseReceipt"("tenantId","status"); CREATE INDEX "PurchaseReceipt_tenantId_deletedAt_idx" ON "PurchaseReceipt"("tenantId","deletedAt");
CREATE UNIQUE INDEX "PurchaseReceiptItem_tenantId_id_key" ON "PurchaseReceiptItem"("tenantId","id"); CREATE INDEX "PurchaseReceiptItem_tenantId_idx" ON "PurchaseReceiptItem"("tenantId"); CREATE INDEX "PurchaseReceiptItem_tenantId_receiptId_idx" ON "PurchaseReceiptItem"("tenantId","receiptId"); CREATE INDEX "PurchaseReceiptItem_tenantId_skuId_idx" ON "PurchaseReceiptItem"("tenantId","skuId");
CREATE UNIQUE INDEX "PurchaseReturn_tenantId_id_key" ON "PurchaseReturn"("tenantId","id"); CREATE UNIQUE INDEX "PurchaseReturn_tenantId_returnNo_key" ON "PurchaseReturn"("tenantId","returnNo"); CREATE INDEX "PurchaseReturn_tenantId_idx" ON "PurchaseReturn"("tenantId"); CREATE INDEX "PurchaseReturn_tenantId_receiptId_idx" ON "PurchaseReturn"("tenantId","receiptId"); CREATE INDEX "PurchaseReturn_tenantId_status_idx" ON "PurchaseReturn"("tenantId","status"); CREATE INDEX "PurchaseReturn_tenantId_deletedAt_idx" ON "PurchaseReturn"("tenantId","deletedAt");
CREATE UNIQUE INDEX "PurchaseReturnItem_tenantId_id_key" ON "PurchaseReturnItem"("tenantId","id"); CREATE INDEX "PurchaseReturnItem_tenantId_idx" ON "PurchaseReturnItem"("tenantId"); CREATE INDEX "PurchaseReturnItem_tenantId_returnId_idx" ON "PurchaseReturnItem"("tenantId","returnId"); CREATE INDEX "PurchaseReturnItem_tenantId_skuId_idx" ON "PurchaseReturnItem"("tenantId","skuId");
CREATE UNIQUE INDEX "Transfer_tenantId_id_key" ON "Transfer"("tenantId","id"); CREATE UNIQUE INDEX "Transfer_tenantId_transferNo_key" ON "Transfer"("tenantId","transferNo"); CREATE INDEX "Transfer_tenantId_idx" ON "Transfer"("tenantId"); CREATE INDEX "Transfer_tenantId_status_idx" ON "Transfer"("tenantId","status"); CREATE INDEX "Transfer_tenantId_deletedAt_idx" ON "Transfer"("tenantId","deletedAt");
CREATE UNIQUE INDEX "TransferItem_tenantId_id_key" ON "TransferItem"("tenantId","id"); CREATE INDEX "TransferItem_tenantId_idx" ON "TransferItem"("tenantId"); CREATE INDEX "TransferItem_tenantId_transferId_idx" ON "TransferItem"("tenantId","transferId"); CREATE INDEX "TransferItem_tenantId_skuId_idx" ON "TransferItem"("tenantId","skuId");
CREATE UNIQUE INDEX "Adjustment_tenantId_id_key" ON "Adjustment"("tenantId","id"); CREATE UNIQUE INDEX "Adjustment_tenantId_adjustNo_key" ON "Adjustment"("tenantId","adjustNo"); CREATE INDEX "Adjustment_tenantId_idx" ON "Adjustment"("tenantId"); CREATE INDEX "Adjustment_tenantId_status_idx" ON "Adjustment"("tenantId","status"); CREATE INDEX "Adjustment_tenantId_deletedAt_idx" ON "Adjustment"("tenantId","deletedAt");
CREATE UNIQUE INDEX "AdjustmentItem_tenantId_id_key" ON "AdjustmentItem"("tenantId","id"); CREATE INDEX "AdjustmentItem_tenantId_idx" ON "AdjustmentItem"("tenantId"); CREATE INDEX "AdjustmentItem_tenantId_adjustmentId_idx" ON "AdjustmentItem"("tenantId","adjustmentId"); CREATE INDEX "AdjustmentItem_tenantId_skuId_idx" ON "AdjustmentItem"("tenantId","skuId");

ALTER TABLE "Inventory" ADD CONSTRAINT "Inventory_tenantId_fkey" FOREIGN KEY("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE "Inventory" ADD CONSTRAINT "Inventory_tenantId_skuId_fkey" FOREIGN KEY("tenantId","skuId") REFERENCES "ProductSku"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE "Inventory" ADD CONSTRAINT "Inventory_tenantId_warehouseId_fkey" FOREIGN KEY("tenantId","warehouseId") REFERENCES "Warehouse"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryLog" ADD CONSTRAINT "InventoryLog_tenantId_fkey" FOREIGN KEY("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE "InventoryLog" ADD CONSTRAINT "InventoryLog_tenantId_skuId_fkey" FOREIGN KEY("tenantId","skuId") REFERENCES "ProductSku"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE "InventoryLog" ADD CONSTRAINT "InventoryLog_tenantId_warehouseId_fkey" FOREIGN KEY("tenantId","warehouseId") REFERENCES "Warehouse"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_tenantId_fkey" FOREIGN KEY("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_tenantId_supplierId_fkey" FOREIGN KEY("tenantId","supplierId") REFERENCES "Supplier"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_tenantId_warehouseId_fkey" FOREIGN KEY("tenantId","warehouseId") REFERENCES "Warehouse"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_tenantId_fkey" FOREIGN KEY("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_tenantId_purchaseId_fkey" FOREIGN KEY("tenantId","purchaseId") REFERENCES "Purchase"("tenantId","id") ON DELETE CASCADE ON UPDATE CASCADE; ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_tenantId_skuId_fkey" FOREIGN KEY("tenantId","skuId") REFERENCES "ProductSku"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseReceipt" ADD CONSTRAINT "PurchaseReceipt_tenantId_fkey" FOREIGN KEY("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE "PurchaseReceipt" ADD CONSTRAINT "PurchaseReceipt_tenantId_purchaseId_fkey" FOREIGN KEY("tenantId","purchaseId") REFERENCES "Purchase"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE "PurchaseReceipt" ADD CONSTRAINT "PurchaseReceipt_tenantId_warehouseId_fkey" FOREIGN KEY("tenantId","warehouseId") REFERENCES "Warehouse"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseReceiptItem" ADD CONSTRAINT "PurchaseReceiptItem_tenantId_fkey" FOREIGN KEY("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE "PurchaseReceiptItem" ADD CONSTRAINT "PurchaseReceiptItem_tenantId_receiptId_fkey" FOREIGN KEY("tenantId","receiptId") REFERENCES "PurchaseReceipt"("tenantId","id") ON DELETE CASCADE ON UPDATE CASCADE; ALTER TABLE "PurchaseReceiptItem" ADD CONSTRAINT "PurchaseReceiptItem_tenantId_skuId_fkey" FOREIGN KEY("tenantId","skuId") REFERENCES "ProductSku"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_tenantId_fkey" FOREIGN KEY("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_tenantId_receiptId_fkey" FOREIGN KEY("tenantId","receiptId") REFERENCES "PurchaseReceipt"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_tenantId_supplierId_fkey" FOREIGN KEY("tenantId","supplierId") REFERENCES "Supplier"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_tenantId_warehouseId_fkey" FOREIGN KEY("tenantId","warehouseId") REFERENCES "Warehouse"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseReturnItem" ADD CONSTRAINT "PurchaseReturnItem_tenantId_fkey" FOREIGN KEY("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE "PurchaseReturnItem" ADD CONSTRAINT "PurchaseReturnItem_tenantId_returnId_fkey" FOREIGN KEY("tenantId","returnId") REFERENCES "PurchaseReturn"("tenantId","id") ON DELETE CASCADE ON UPDATE CASCADE; ALTER TABLE "PurchaseReturnItem" ADD CONSTRAINT "PurchaseReturnItem_tenantId_skuId_fkey" FOREIGN KEY("tenantId","skuId") REFERENCES "ProductSku"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_tenantId_fkey" FOREIGN KEY("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_tenantId_fromId_fkey" FOREIGN KEY("tenantId","fromId") REFERENCES "Warehouse"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_tenantId_toId_fkey" FOREIGN KEY("tenantId","toId") REFERENCES "Warehouse"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TransferItem" ADD CONSTRAINT "TransferItem_tenantId_fkey" FOREIGN KEY("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE "TransferItem" ADD CONSTRAINT "TransferItem_tenantId_transferId_fkey" FOREIGN KEY("tenantId","transferId") REFERENCES "Transfer"("tenantId","id") ON DELETE CASCADE ON UPDATE CASCADE; ALTER TABLE "TransferItem" ADD CONSTRAINT "TransferItem_tenantId_skuId_fkey" FOREIGN KEY("tenantId","skuId") REFERENCES "ProductSku"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Adjustment" ADD CONSTRAINT "Adjustment_tenantId_fkey" FOREIGN KEY("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE "Adjustment" ADD CONSTRAINT "Adjustment_tenantId_warehouseId_fkey" FOREIGN KEY("tenantId","warehouseId") REFERENCES "Warehouse"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AdjustmentItem" ADD CONSTRAINT "AdjustmentItem_tenantId_fkey" FOREIGN KEY("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE; ALTER TABLE "AdjustmentItem" ADD CONSTRAINT "AdjustmentItem_tenantId_adjustmentId_fkey" FOREIGN KEY("tenantId","adjustmentId") REFERENCES "Adjustment"("tenantId","id") ON DELETE CASCADE ON UPDATE CASCADE; ALTER TABLE "AdjustmentItem" ADD CONSTRAINT "AdjustmentItem_tenantId_skuId_fkey" FOREIGN KEY("tenantId","skuId") REFERENCES "ProductSku"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- createdBy also obeys the tenant boundary at database level.
ALTER TABLE "InventoryLog" ADD CONSTRAINT "InventoryLog_createdBy_tenant_fkey" FOREIGN KEY("tenantId","createdBy") REFERENCES "User"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_createdBy_tenant_fkey" FOREIGN KEY("tenantId","createdBy") REFERENCES "User"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseReceipt" ADD CONSTRAINT "PurchaseReceipt_createdBy_tenant_fkey" FOREIGN KEY("tenantId","createdBy") REFERENCES "User"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_createdBy_tenant_fkey" FOREIGN KEY("tenantId","createdBy") REFERENCES "User"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_createdBy_tenant_fkey" FOREIGN KEY("tenantId","createdBy") REFERENCES "User"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Adjustment" ADD CONSTRAINT "Adjustment_createdBy_tenant_fkey" FOREIGN KEY("tenantId","createdBy") REFERENCES "User"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;

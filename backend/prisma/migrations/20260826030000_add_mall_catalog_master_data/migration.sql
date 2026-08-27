-- 阶段 1：商品中心与基础主数据。所有表均直接归属租户，父子关系使用组合外键。
CREATE TYPE "CustomerType" AS ENUM ('INDIVIDUAL', 'COMPANY');
CREATE TYPE "SkuStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'DELETED');

CREATE TABLE "Unit" (
  "id" SERIAL NOT NULL, "tenantId" INTEGER NOT NULL, "name" TEXT NOT NULL,
  "code" TEXT NOT NULL, "sort" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, "deletedAt" TIMESTAMP(3),
  CONSTRAINT "Unit_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Unit_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Unit_tenantId_id_key" ON "Unit"("tenantId", "id");
CREATE UNIQUE INDEX "Unit_tenantId_name_key" ON "Unit"("tenantId", "name");
CREATE UNIQUE INDEX "Unit_tenantId_code_key" ON "Unit"("tenantId", "code");
CREATE INDEX "Unit_tenantId_idx" ON "Unit"("tenantId");
CREATE INDEX "Unit_tenantId_deletedAt_idx" ON "Unit"("tenantId", "deletedAt");

CREATE TABLE "Category" (
  "id" SERIAL NOT NULL, "tenantId" INTEGER NOT NULL, "name" TEXT NOT NULL,
  "code" TEXT NOT NULL, "subtitle" TEXT, "remark" TEXT, "parentId" INTEGER,
  "level" INTEGER NOT NULL DEFAULT 1, "sort" INTEGER NOT NULL DEFAULT 0,
  "mallRecommend" BOOLEAN NOT NULL DEFAULT false, "mallRecommendSort" INTEGER NOT NULL DEFAULT 0,
  "icon" TEXT, "image" TEXT, "isEnabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, "deletedAt" TIMESTAMP(3),
  CONSTRAINT "Category_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Category_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Category_parent_fkey_placeholder" CHECK ("parentId" IS NULL OR "parentId" > 0)
);
CREATE UNIQUE INDEX "Category_tenantId_id_key" ON "Category"("tenantId", "id");
CREATE UNIQUE INDEX "Category_tenantId_code_key" ON "Category"("tenantId", "code");
CREATE INDEX "Category_tenantId_idx" ON "Category"("tenantId");
CREATE INDEX "Category_tenantId_parentId_idx" ON "Category"("tenantId", "parentId");
CREATE INDEX "Category_tenantId_deletedAt_idx" ON "Category"("tenantId", "deletedAt");

CREATE TABLE "Brand" (
  "id" SERIAL NOT NULL, "tenantId" INTEGER NOT NULL, "name" TEXT NOT NULL,
  "logo" TEXT, "description" TEXT, "sort" INTEGER NOT NULL DEFAULT 0,
  "isEnabled" BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, "deletedAt" TIMESTAMP(3),
  CONSTRAINT "Brand_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Brand_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Brand_tenantId_id_key" ON "Brand"("tenantId", "id");
CREATE UNIQUE INDEX "Brand_tenantId_name_key" ON "Brand"("tenantId", "name");
CREATE INDEX "Brand_tenantId_idx" ON "Brand"("tenantId");
CREATE INDEX "Brand_tenantId_deletedAt_idx" ON "Brand"("tenantId", "deletedAt");

CREATE TABLE "Product" (
  "id" SERIAL NOT NULL, "tenantId" INTEGER NOT NULL, "name" TEXT NOT NULL,
  "spuCode" TEXT NOT NULL, "categoryId" INTEGER NOT NULL, "brandId" INTEGER,
  "description" TEXT, "detail" TEXT, "mainImage" TEXT, "images" TEXT[] NOT NULL,
  "unitId" INTEGER NOT NULL, "specTemplate" JSONB, "isEnabled" BOOLEAN NOT NULL DEFAULT true,
  "mallEnabled" BOOLEAN NOT NULL DEFAULT false, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, "deletedAt" TIMESTAMP(3),
  CONSTRAINT "Product_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Product_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Product_relation_ids_check" CHECK ("categoryId" > 0 AND "unitId" > 0 AND ("brandId" IS NULL OR "brandId" > 0))
);
CREATE UNIQUE INDEX "Product_tenantId_id_key" ON "Product"("tenantId", "id");
CREATE UNIQUE INDEX "Product_tenantId_spuCode_key" ON "Product"("tenantId", "spuCode");
CREATE INDEX "Product_tenantId_idx" ON "Product"("tenantId");
CREATE INDEX "Product_tenantId_categoryId_idx" ON "Product"("tenantId", "categoryId");
CREATE INDEX "Product_tenantId_brandId_idx" ON "Product"("tenantId", "brandId");
CREATE INDEX "Product_tenantId_unitId_idx" ON "Product"("tenantId", "unitId");
CREATE INDEX "Product_tenantId_deletedAt_idx" ON "Product"("tenantId", "deletedAt");

CREATE TABLE "ProductSku" (
  "id" SERIAL NOT NULL, "tenantId" INTEGER NOT NULL, "skuCode" TEXT NOT NULL,
  "productId" INTEGER NOT NULL, "specs" JSONB NOT NULL, "costPrice" DECIMAL(12,2) NOT NULL,
  "salePrice" DECIMAL(12,2) NOT NULL, "marketPrice" DECIMAL(12,2), "image" TEXT,
  "barcode" TEXT, "weight" DECIMAL(10,3), "volume" DECIMAL(10,3),
  "isDefault" BOOLEAN NOT NULL DEFAULT false, "sort" INTEGER NOT NULL DEFAULT 0,
  "status" "SkuStatus" NOT NULL DEFAULT 'ACTIVE', "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, "deletedAt" TIMESTAMP(3),
  CONSTRAINT "ProductSku_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductSku_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ProductSku_product_id_check" CHECK ("productId" > 0)
);
CREATE UNIQUE INDEX "ProductSku_tenantId_id_key" ON "ProductSku"("tenantId", "id");
CREATE UNIQUE INDEX "ProductSku_tenantId_skuCode_key" ON "ProductSku"("tenantId", "skuCode");
CREATE UNIQUE INDEX "ProductSku_tenantId_barcode_key" ON "ProductSku"("tenantId", "barcode");
CREATE INDEX "ProductSku_tenantId_idx" ON "ProductSku"("tenantId");
CREATE INDEX "ProductSku_tenantId_productId_idx" ON "ProductSku"("tenantId", "productId");
CREATE INDEX "ProductSku_tenantId_deletedAt_idx" ON "ProductSku"("tenantId", "deletedAt");

CREATE TABLE "ProductMallInfo" (
  "id" SERIAL NOT NULL, "tenantId" INTEGER NOT NULL, "productId" INTEGER NOT NULL,
  "name" TEXT, "description" TEXT, "detail" TEXT, "mainImage" TEXT, "images" JSONB,
  "isHot" BOOLEAN NOT NULL DEFAULT false, "hotSort" INTEGER NOT NULL DEFAULT 0, "hotLabel" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductMallInfo_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductMallInfo_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ProductMallInfo_product_id_check" CHECK ("productId" > 0)
);
CREATE UNIQUE INDEX "ProductMallInfo_tenantId_id_key" ON "ProductMallInfo"("tenantId", "id");
CREATE UNIQUE INDEX "ProductMallInfo_tenantId_productId_key" ON "ProductMallInfo"("tenantId", "productId");
CREATE INDEX "ProductMallInfo_tenantId_idx" ON "ProductMallInfo"("tenantId");

CREATE TABLE "ProductMallStat" (
  "id" SERIAL NOT NULL, "tenantId" INTEGER NOT NULL, "productId" INTEGER NOT NULL,
  "saleQty7d" INTEGER NOT NULL DEFAULT 0, "saleQty30d" INTEGER NOT NULL DEFAULT 0,
  "orderCount7d" INTEGER NOT NULL DEFAULT 0, "orderCount30d" INTEGER NOT NULL DEFAULT 0,
  "hotScore" DOUBLE PRECISION NOT NULL DEFAULT 0, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductMallStat_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductMallStat_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ProductMallStat_product_id_check" CHECK ("productId" > 0)
);
CREATE UNIQUE INDEX "ProductMallStat_tenantId_id_key" ON "ProductMallStat"("tenantId", "id");
CREATE UNIQUE INDEX "ProductMallStat_tenantId_productId_key" ON "ProductMallStat"("tenantId", "productId");
CREATE INDEX "ProductMallStat_tenantId_idx" ON "ProductMallStat"("tenantId");
CREATE INDEX "ProductMallStat_tenantId_hotScore_idx" ON "ProductMallStat"("tenantId", "hotScore");

CREATE TABLE "ProductSkuMallInfo" (
  "id" SERIAL NOT NULL, "tenantId" INTEGER NOT NULL, "skuId" INTEGER NOT NULL,
  "salePrice" DECIMAL(12,2), "marketPrice" DECIMAL(12,2), "image" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductSkuMallInfo_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductSkuMallInfo_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ProductSkuMallInfo_sku_id_check" CHECK ("skuId" > 0)
);
CREATE UNIQUE INDEX "ProductSkuMallInfo_tenantId_id_key" ON "ProductSkuMallInfo"("tenantId", "id");
CREATE UNIQUE INDEX "ProductSkuMallInfo_tenantId_skuId_key" ON "ProductSkuMallInfo"("tenantId", "skuId");
CREATE INDEX "ProductSkuMallInfo_tenantId_idx" ON "ProductSkuMallInfo"("tenantId");

CREATE TABLE "Warehouse" (
  "id" SERIAL NOT NULL, "tenantId" INTEGER NOT NULL, "name" TEXT NOT NULL, "code" TEXT NOT NULL,
  "address" TEXT, "contact" TEXT, "phone" TEXT, "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "isEnabled" BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, "deletedAt" TIMESTAMP(3), CONSTRAINT "Warehouse_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Warehouse_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Warehouse_tenantId_id_key" ON "Warehouse"("tenantId", "id");
CREATE UNIQUE INDEX "Warehouse_tenantId_code_key" ON "Warehouse"("tenantId", "code");
CREATE INDEX "Warehouse_tenantId_idx" ON "Warehouse"("tenantId");
CREATE INDEX "Warehouse_tenantId_deletedAt_idx" ON "Warehouse"("tenantId", "deletedAt");

CREATE TABLE "Supplier" (
  "id" SERIAL NOT NULL, "tenantId" INTEGER NOT NULL, "name" TEXT NOT NULL, "code" TEXT NOT NULL,
  "contact" TEXT, "phone" TEXT, "email" TEXT, "address" TEXT, "bankName" TEXT, "bankAccount" TEXT,
  "taxNo" TEXT, "creditLimit" DECIMAL(12,2), "period" INTEGER NOT NULL DEFAULT 30,
  "isEnabled" BOOLEAN NOT NULL DEFAULT true, "remark" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, "deletedAt" TIMESTAMP(3), CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Supplier_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Supplier_tenantId_id_key" ON "Supplier"("tenantId", "id");
CREATE UNIQUE INDEX "Supplier_tenantId_code_key" ON "Supplier"("tenantId", "code");
CREATE INDEX "Supplier_tenantId_idx" ON "Supplier"("tenantId");
CREATE INDEX "Supplier_tenantId_deletedAt_idx" ON "Supplier"("tenantId", "deletedAt");

CREATE TABLE "Customer" (
  "id" SERIAL NOT NULL, "tenantId" INTEGER NOT NULL, "name" TEXT NOT NULL, "code" TEXT NOT NULL,
  "type" "CustomerType" NOT NULL DEFAULT 'INDIVIDUAL', "contact" TEXT, "phone" TEXT, "email" TEXT,
  "address" TEXT, "creditLimit" DECIMAL(12,2), "period" INTEGER NOT NULL DEFAULT 0,
  "isEnabled" BOOLEAN NOT NULL DEFAULT true, "remark" TEXT, "passwordHash" TEXT,
  "wechatOpenId" TEXT, "wechatUnionId" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, "deletedAt" TIMESTAMP(3), CONSTRAINT "Customer_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Customer_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Customer_tenantId_id_key" ON "Customer"("tenantId", "id");
CREATE UNIQUE INDEX "Customer_tenantId_code_key" ON "Customer"("tenantId", "code");
CREATE UNIQUE INDEX "Customer_tenantId_phone_key" ON "Customer"("tenantId", "phone");
CREATE UNIQUE INDEX "Customer_tenantId_wechatOpenId_key" ON "Customer"("tenantId", "wechatOpenId");
CREATE INDEX "Customer_tenantId_idx" ON "Customer"("tenantId");
CREATE INDEX "Customer_tenantId_deletedAt_idx" ON "Customer"("tenantId", "deletedAt");

CREATE TABLE "Banner" (
  "id" SERIAL NOT NULL, "tenantId" INTEGER NOT NULL, "title" TEXT NOT NULL, "tag" TEXT, "subtitle" TEXT,
  "image" TEXT NOT NULL, "jumpEnabled" BOOLEAN NOT NULL DEFAULT false, "jumpPath" TEXT,
  "sort" INTEGER NOT NULL DEFAULT 0, "remark" TEXT, "isEnabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TIMESTAMP(3), CONSTRAINT "Banner_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Banner_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Banner_tenantId_id_key" ON "Banner"("tenantId", "id");
CREATE INDEX "Banner_tenantId_idx" ON "Banner"("tenantId");
CREATE INDEX "Banner_tenantId_deletedAt_idx" ON "Banner"("tenantId", "deletedAt");
CREATE INDEX "Banner_tenantId_isEnabled_sort_idx" ON "Banner"("tenantId", "isEnabled", "sort");

CREATE TABLE "MallHotSearchKeyword" (
  "id" SERIAL NOT NULL, "tenantId" INTEGER NOT NULL, "keyword" TEXT NOT NULL,
  "sort" INTEGER NOT NULL DEFAULT 0, "isEnabled" BOOLEAN NOT NULL DEFAULT true,
  "searchCount" INTEGER NOT NULL DEFAULT 0, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, "deletedAt" TIMESTAMP(3), CONSTRAINT "MallHotSearchKeyword_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MallHotSearchKeyword_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MallHotSearchKeyword_tenantId_id_key" ON "MallHotSearchKeyword"("tenantId", "id");
CREATE UNIQUE INDEX "MallHotSearchKeyword_tenantId_keyword_key" ON "MallHotSearchKeyword"("tenantId", "keyword");
CREATE INDEX "MallHotSearchKeyword_tenantId_idx" ON "MallHotSearchKeyword"("tenantId");
CREATE INDEX "MallHotSearchKeyword_tenantId_deletedAt_idx" ON "MallHotSearchKeyword"("tenantId", "deletedAt");
CREATE INDEX "MallHotSearchKeyword_tenantId_isEnabled_sort_idx" ON "MallHotSearchKeyword"("tenantId", "isEnabled", "sort");

-- Composite foreign keys are added after the referenced tenant-local unique
-- indexes exist (PostgreSQL requires the referenced key at FK creation time).
ALTER TABLE "Category" ADD CONSTRAINT "Category_parent_fkey" FOREIGN KEY ("tenantId", "parentId") REFERENCES "Category"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Product" ADD CONSTRAINT "Product_category_fkey" FOREIGN KEY ("tenantId", "categoryId") REFERENCES "Category"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Product" ADD CONSTRAINT "Product_brand_fkey" FOREIGN KEY ("tenantId", "brandId") REFERENCES "Brand"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Product" ADD CONSTRAINT "Product_unit_fkey" FOREIGN KEY ("tenantId", "unitId") REFERENCES "Unit"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductSku" ADD CONSTRAINT "ProductSku_product_fkey" FOREIGN KEY ("tenantId", "productId") REFERENCES "Product"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductMallInfo" ADD CONSTRAINT "ProductMallInfo_product_fkey" FOREIGN KEY ("tenantId", "productId") REFERENCES "Product"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductMallStat" ADD CONSTRAINT "ProductMallStat_product_fkey" FOREIGN KEY ("tenantId", "productId") REFERENCES "Product"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductSkuMallInfo" ADD CONSTRAINT "ProductSkuMallInfo_sku_fkey" FOREIGN KEY ("tenantId", "skuId") REFERENCES "ProductSku"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

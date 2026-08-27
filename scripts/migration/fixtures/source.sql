BEGIN;

INSERT INTO "User" (id, username, password, name, "wechatOpenId", "wechatUnionId", "createdAt", "updatedAt")
VALUES (1, 'legacy-customer', 'legacy-password-hash', 'Legacy Customer', 'openid-stage6', 'unionid-stage6', now(), now());

INSERT INTO "Unit" (id, name, code, sort, "updatedAt") VALUES (1, '件', 'PIECE', 1, now());
INSERT INTO "Category" (id, name, code, level, sort, icon, "updatedAt") VALUES (200, '父分类', 'PARENT', 1, 1, 'categories/parent-stage6.png', now());
INSERT INTO "Category" (id, name, code, "parentId", level, sort, image, "updatedAt") VALUES (100, '子分类', 'CHILD', 200, 2, 1, 'categories/child-stage6.png', now());
INSERT INTO "Brand" (id, name, logo, description, sort, "updatedAt") VALUES (1, 'Stage6 Brand', 'brands/stage6.png', 'migration fixture', 1, now());
INSERT INTO "Warehouse" (id, name, code, "isDefault", "updatedAt") VALUES
  (1, '主仓', 'MAIN', true, now()),
  (2, '分仓', 'SECONDARY', false, now());
INSERT INTO "Supplier" (id, name, code, contact, phone, email, "updatedAt")
VALUES (1, 'Stage6 Supplier', 'SUP-STAGE6', 'Supplier Contact', '13800138000', 'supplier@example.com', now());
INSERT INTO "Customer" (id, name, code, phone, email, "userId", "updatedAt")
VALUES (1, 'Stage6 Customer', 'CUS-STAGE6', '13900139000', 'customer@example.com', 1, now());
INSERT INTO "CustomerAddress" (id, "customerId", "receiverName", "receiverPhone", province, city, district, address, "isDefault", "updatedAt")
VALUES (1, 1, 'Receiver', '13700137000', '浙江省', '杭州市', '西湖区', 'Stage6 Road 1', true, now());
INSERT INTO "Banner" (id, title, image, tag, subtitle, sort, "updatedAt")
VALUES (1, 'Stage6 Banner', 'products/banner-stage6.png', 'fixture', 'migration fixture', 1, now());
INSERT INTO "MallHotSearchKeyword" (id, keyword, sort, "updatedAt") VALUES (1, 'stage6 keyword', 1, now());

INSERT INTO "Product" (id, name, "spuCode", "categoryId", "brandId", "unitId", detail, "mainImage", images, "specTemplate", "isEnabled", "mallEnabled", "updatedAt")
VALUES (1, 'Stage6 Product', 'SPU-STAGE6', 100, 1, 1, '<p><img src="products/rich-stage6.png"></p>', 'products/main-stage6.png', ARRAY['products/detail-stage6.png'], '{"guideImage":"products/spec-stage6.png"}'::jsonb, true, true, now());
INSERT INTO "ProductSku" (id, "skuCode", "productId", specs, "costPrice", "salePrice", "marketPrice", image, barcode, "isDefault", sort, status, "updatedAt")
VALUES (1, 'SKU-STAGE6', 1, '{"size":"one"}'::jsonb, 40, 100, 120, 'products/sku-stage6.png', 'STAGE60001', true, 1, 'ACTIVE', now());
INSERT INTO "ProductMallInfo" ("productId", name, description, detail, "mainImage", images, "isHot", "hotSort", "updatedAt")
VALUES (1, 'Stage6 Mall Product', 'migration fixture', '<section><img data-src="products/mall-rich-stage6.png"></section>', 'products/mall-main-stage6.png', '["products/mall-detail-stage6.png"]'::jsonb, true, 1, now());
INSERT INTO "ProductMallStat" ("productId", "saleQty7d", "saleQty30d", "orderCount7d", "orderCount30d", "hotScore", "updatedAt")
VALUES (1, 1, 2, 1, 2, 9.5, now());
INSERT INTO "ProductSkuMallInfo" ("skuId", "salePrice", "marketPrice", image, "updatedAt")
VALUES (1, 98, 120, 'products/mall-sku-stage6.png', now());
INSERT INTO "Inventory" (id, "skuId", "warehouseId", quantity, locked, available, "minStock", "maxStock", location, "updatedAt")
VALUES (1, 1, 1, 20, 2, 18, 2, 100, 'A-01', now());

INSERT INTO "Purchase" (id, "orderNo", "supplierId", "warehouseId", "totalAmount", discount, payable, paid, status, "createdBy", "updatedAt")
VALUES (1, 'PO-STAGE6', 1, 1, 400, 0, 400, 400, 'COMPLETED', 1, now());
INSERT INTO "PurchaseItem" (id, "purchaseId", "skuId", quantity, received, price, amount)
VALUES (1, 1, 1, 10, 10, 40, 400);
INSERT INTO "PurchaseReceipt" (id, "receiptNo", "purchaseId", "warehouseId", status, "totalAmount", "createdBy", "updatedAt")
VALUES (1, 'PR-STAGE6', 1, 1, 'RECEIVED', 400, 1, now());
INSERT INTO "PurchaseReceiptItem" (id, "receiptId", "skuId", quantity, price) VALUES (1, 1, 1, 10, 40);
INSERT INTO "PurchaseReturn" (id, "returnNo", "receiptId", "supplierId", "warehouseId", "totalAmount", status, "createdBy", "updatedAt")
VALUES (1, 'PRET-STAGE6', 1, 1, 1, 40, 'COMPLETED', 1, now());
INSERT INTO "PurchaseReturnItem" (id, "returnId", "skuId", quantity, price, amount) VALUES (1, 1, 1, 1, 40, 40);
INSERT INTO "Transfer" (id, "transferNo", "fromId", "toId", status, "createdBy", "updatedAt")
VALUES (1, 'TR-STAGE6', 1, 2, 'COMPLETED', 1, now());
INSERT INTO "TransferItem" (id, "transferId", "skuId", quantity) VALUES (1, 1, 1, 1);
INSERT INTO "Adjustment" (id, "adjustNo", "warehouseId", status, "createdBy", "updatedAt")
VALUES (1, 'ADJ-STAGE6', 1, 'COMPLETED', 1, now());
INSERT INTO "AdjustmentItem" (id, "adjustmentId", "skuId", "bookQty", "actualQty", "diffQty") VALUES (1, 1, 1, 19, 20, 1);

INSERT INTO "Coupon" (id, name, code, type, "thresholdAmount", "discountAmount", "totalCount", "perLimit", "receivedCount", "usedCount", "startTime", "endTime", "channelScope", "updatedAt")
VALUES (1, 'Stage6 Coupon', 'CP-STAGE6', 'CASH', 50, 10, 100, 1, 1, 1, now() - interval '1 day', now() + interval '30 days', ARRAY['MALL'], now());
INSERT INTO "CouponExchangeCode" (id, "couponId", code, status, "customerId", "usedAt", "updatedAt")
VALUES (1, 1, 'EX-STAGE6', 'USED', 1, now(), now());
INSERT INTO "CouponReceive" (id, "couponId", "customerId", status, source, "validFrom", "validTo", "usedAt", "updatedAt")
VALUES (1, 1, 1, 'USED', 'EXCHANGE_CODE', now() - interval '1 day', now() + interval '30 days', now(), now());

INSERT INTO "Order" (id, "orderNo", type, "customerId", "addressId", "couponReceiveId", "receiverName", "receiverPhone", "receiverAddress", "totalAmount", discount, freight, payable, paid, status, "payStatus", "shipStatus", "createdBy", "updatedAt")
VALUES (1, 'SO-STAGE6', 'MALL', 1, 1, 1, 'Receiver', '13700137000', 'Stage6 Road 1', 100, 10, 0, 90, 90, 'COMPLETED', 'PAID', 'RECEIVED', 1, now());
INSERT INTO "OrderItem" (id, "orderId", "skuId", quantity, shipped, price, amount) VALUES (1, 1, 1, 1, 1, 100, 100);
INSERT INTO "Shipment" (id, "shipmentNo", "orderId", "warehouseId", "logisticsCompany", "trackingNo", status, "createdBy", "updatedAt")
VALUES (1, 'SHIP-STAGE6', 1, 1, 'Fixture Express', 'TRACK-STAGE6', 'RECEIVED', 1, now());
INSERT INTO "ShipmentItem" (id, "shipmentId", "skuId", "warehouseId", quantity, "costSnapshot") VALUES (1, 1, 1, 1, 1, 40);
INSERT INTO "SaleReturn" (id, "returnNo", "shipmentId", "customerId", "warehouseId", "totalAmount", status, "createdBy", "updatedAt")
VALUES (1, 'SRET-STAGE6', 1, 1, 1, 20, 'COMPLETED', 1, now());
INSERT INTO "SaleReturnItem" (id, "returnId", "skuId", quantity, price, amount) VALUES (1, 1, 1, 1, 20, 20);
INSERT INTO "Payment" (id, type, "bizType", "orderId", amount, method, status, "thirdTradeNo", "paidAt", "createdBy", "updatedAt")
VALUES (1, 'RECEIPT', 'ORDER', 1, 90, 'WECHAT', 'COMPLETED', 'WX-STAGE6', now(), 1, now());
INSERT INTO "PaymentRefund" (id, "refundNo", "paymentId", "orderId", amount, reason, status, "thirdRefundNo", "successAt", "createdBy", "updatedAt")
VALUES (1, 'RF-STAGE6', 1, 1, 20, 'fixture refund', 'SUCCESS', 'WXR-STAGE6', now(), 1, now());

INSERT INTO "PrintTemplate" (id, name, "bizType", content, "updatedAt") VALUES (1, 'Stage6 Template', 'ORDER', '{"fixture":true}'::jsonb, now());
INSERT INTO "Printer" (id, name, device, "updatedAt") VALUES (1, 'Stage6 Printer', 'DEVICE-STAGE6', now());
INSERT INTO "PrinterConfig" (id, name, "templateId", "printerId", "isDefault", "updatedAt") VALUES (1, 'Stage6 Print Config', 1, 1, true, now());

INSERT INTO "Favorite" (id, "userId", "productId") VALUES (1, 1, 1);
INSERT INTO "BrowseHistory" (id, "userId", "productId", "viewCount") VALUES (1, 1, 1, 3);
INSERT INTO "Cart" (id, "userId", "skuId", quantity, selected, "updatedAt") VALUES (1, 1, 1, 2, true, now());
INSERT INTO "Review" (id, "reviewNo", "orderId", "orderItemId", "productId", "skuId", "userId", "customerId", rating, content, images, status, "updatedAt")
VALUES (1, 'REV-STAGE6', 1, 1, 1, 1, 1, 1, 5, 'migration fixture review', ARRAY['reviews/stage6.png'], 'APPROVED', now());
INSERT INTO "ProductReviewStat" (id, "productId", "totalCount", "goodCount", "withImageCount", "avgRating", "updatedAt") VALUES (1, 1, 1, 1, 1, 5, now());
INSERT INTO "InventoryLog" (id, type, "skuId", "warehouseId", quantity, before, after, "bizType", "bizId", "bizNo", "createdBy", "costAmount", "unitCost")
VALUES (1, 'IN_PURCHASE', 1, 1, 10, 10, 20, 'PURCHASE_RECEIPT', 1, 'PR-STAGE6', 1, 400, 40);

INSERT INTO "BalanceAccount" (id, "customerId", "availableBalance", "frozenBalance", "totalRecharged", "totalConsumed", "totalRefunded", "totalPresented", "updatedAt")
VALUES (1, 1, 80, 0, 100, 30, 10, 0, now());
INSERT INTO "BalanceLog" (id, "accountId", "customerId", type, "changeAmount", "balanceBefore", "balanceAfter", "bizType", "bizId", "bizNo", "createdBy")
VALUES (1, 1, 1, 'CONSUME', -20, 100, 80, 'ORDER', 1, 'SO-STAGE6', 1);
INSERT INTO "MallRechargePackage" (id, name, "rechargeAmount", tag, sort, "updatedAt") VALUES (1, 'Stage6 Package', 100, 'fixture', 1, now());
INSERT INTO "MallRechargeActivity" (id, name, "bonusAmount", tag, sort, "updatedAt") VALUES (1, 'Stage6 Activity', 10, 'fixture', 1, now());
INSERT INTO "MallRechargePackageActivity" (id, "packageId", "activityId", sort, "isEnabled", "updatedAt") VALUES (1, 1, 1, 1, true, now());
INSERT INTO "BalanceRechargeOrder" (id, "rechargeNo", "accountId", "customerId", amount, "bonusAmount", "packageId", "packageName", "activityId", "activityName", method, status, "outTradeNo", "thirdTradeNo", "paidAt", "createdBy", "updatedAt")
VALUES (1, 'RC-STAGE6', 1, 1, 100, 10, 1, 'Stage6 Package', 1, 'Stage6 Activity', 'WECHAT', 'COMPLETED', 'RCO-STAGE6', 'WXRC-STAGE6', now(), 1, now());

COMMIT;

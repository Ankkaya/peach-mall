# docker-demo 迁移合同清单

本清单固定旧项目的可见业务边界，来源为仓库旁的
`../../../docker-demo/backend/src`、`../../../docker-demo/backend/prisma/schema.prisma`
和 `../../../docker-demo/mobile`。
旧项目只读参考，目标实现以 `peach-mall` 的租户、认证、审计和 API 边界为准。

## 业务模型映射

| 业务域 | 旧模型 | 目标模型 | 关键变化 |
| --- | --- | --- | --- |
| 主数据 | Unit、Category、Brand、Product、ProductSku、ProductMallInfo、ProductMallStat、ProductSkuMallInfo | 同名 | 所有自然键改为租户内唯一；商品关联使用租户组合外键 |
| 供应链 | Warehouse、Supplier、Inventory、InventoryLog | 同名 | 库存流水增加 `operationKey` 幂等键，余额由 ledger 事务维护 |
| 采购 | Purchase、PurchaseItem、PurchaseReceipt、PurchaseReceiptItem、PurchaseReturn、PurchaseReturnItem | 同名 | 单据及明细直接带 `tenantId`，入库/退货经过串行化事务 |
| 库存作业 | Transfer、TransferItem、Adjustment、AdjustmentItem | 同名 | 调拨出入库、盘点完成均为状态条件更新 + ledger |
| 销售履约 | Order、OrderItem、Shipment、ShipmentItem、SaleReturn、SaleReturnItem | 同名 | 商城订单下单时锁定库存；销售退货补充 `orderId`、`shipmentItemId` |
| 交易 | Payment、PaymentRefund、BalanceAccount、BalanceLog、BalanceRechargeOrder | 同名 | 回调按不可猜测 token 恢复租户并校验金额；余额流水带幂等键 |
| 营销 | Coupon、CouponExchangeCode、CouponReceive、MallRechargePackage、MallRechargeActivity | 同名 | 领取/兑换/核销使用可重试的串行化事务 |
| 商城用户 | Customer、CustomerAddress、Cart、Favorite、BrowseHistory、Review、ProductReviewStat | 同名 | Customer 与后台 User 分离；所有客户数据带租户 |
| 外设 | PrintTemplate、Printer、PrinterConfig | 同名 | 模板、设备和配置均不能跨租户引用 |

旧 `Customer.userId` 以及 Cart/Favorite/BrowseHistory/Review 的旧 `userId` 不再建立
User 外键。实际 ETL 将其转换为目标 Customer 映射；找不到映射时进入异常清单，不能猜测归属。

## 管理端 API 与菜单

| 菜单路径 | 资源前缀 | 读权限 | 状态动作 |
| --- | --- | --- | --- |
| `/catalog` | `/products`、`/units`、`/categories`、`/brands`、`/warehouses`、`/suppliers`、`/customers`、`/banners`、`/mall-hot-searches` | `*:read` | CRUD |
| `/supply` | `/inventories`、`/inventory-logs`、`/purchases`、`/purchase-receipts`、`/purchase-returns`、`/transfers`、`/adjustments` | `inventory:read` 等 | `approve`、`confirm`、`complete`、`out`、`in` |
| `/sales` | `/orders`、`/shipments`、`/sale-returns`、`/payments`、`/payment-refunds`、`/print-templates`、`/printers`、`/printer-configs` | `order:read` 等 | `confirm`、`cancel`、`ship`、`receive`、`refund` |
| `/mall-admin` | `/coupons`、`/coupon-exchange-codes`、`/coupon-receives`、`/balance-accounts`、`/recharge-packages`、`/recharge-activities`、`/recharge-orders`、`/reviews` | `coupon:read` 等 | `claim`、`audit`、`reply`、余额调整 |

菜单不是直接复制旧 Menu：由 seed 注册 `SystemMenu`，再通过
`TenantMenuGrant` 和 `RoleMenuGrant` 授权。新租户开通会得到超级管理员、普通用户、
默认仓库、字典和商城/微信配置占位项。

## 状态与金额验收口径

| 链路 | 合法状态顺序 | 对账口径 |
| --- | --- | --- |
| 采购入库 | `PENDING -> RECEIVED` | Inventory.quantity 增加，InventoryLog.quantity 为正，采购明细 received 不超过 quantity |
| 采购退货 | `PENDING -> APPROVED -> COMPLETED` | Inventory.quantity 减少，流水为负，不能低于锁定库存 |
| 调拨 | `PENDING -> OUT -> COMPLETED` | 调出负流水与调入正流水数量相等 |
| 盘点 | `PENDING -> APPROVED -> COMPLETED` | 完成后余额等于 actualQty，差异都有对应流水 |
| 商城订单 | `CONFIRMED -> PROCESSING -> SHIPPED -> COMPLETED`，取消只能发生在未支付且无有效发货单时 | payable = totalAmount - discount + freight；锁定库存只释放一次 |
| 支付/退款 | `PENDING -> COMPLETED`；退款金额累计不超过已支付金额 | 支付成功金额、退款成功金额与订单 paid 对齐；回调重放不重复记账 |
| 优惠券 | `UNUSED -> USED -> UNUSED`（退回） | receivedCount、usedCount 与领取/核销记录一致 |
| 余额 | `RECHARGE/CONSUME/REFUND/ADJUST_*` | balanceAfter = balanceBefore + changeAmount，账户余额等于流水汇总 |

## 可执行验收入口

```sh
# 领域、租户架构、API 契约
cd backend && corepack pnpm exec jest --runInBand

# 真实 PostgreSQL（CI 或 staging）
DATABASE_URL=... corepack pnpm test:tenant-isolation

# 目标 OpenAPI 必须与 mobile 生成契约一致
cd backend && corepack pnpm openapi:mall

# ETL 默认只输出计划；正式执行必须显式设置 DRY_RUN=false
TARGET_TENANT_ID=42 node scripts/migration/migrate.mjs
```

每次真实 ETL 的报告写入 `migration-artifacts/<runId>.json`。报告中的任何
`exceptions` 都必须在切换前清零或由迁移负责人签字处理。

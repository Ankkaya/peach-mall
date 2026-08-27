# 模块页面增删改查功能文档与实现计划

> 文档版本：2026-08-27  
> 适用项目：`peach-mall` 管理端  
> 目标读者：负责实现、补齐或重构模块页面的开发者和大模型

## 1. 文档目标

本文档将管理端菜单逐一映射到页面功能、字段、接口、权限和业务动作，作为后续实现模块页面 CRUD 的执行规格。

“CRUD”在本文档中不只表示四个 HTTP 动词，还要根据业务对象区分以下能力：

| 标记 | 含义 |
|---|---|
| `CRUD` | 可新增、查询、编辑、删除；删除通常仍须遵守后端的软删除规则 |
| `CRU` | 可新增、查询、编辑，不允许删除 |
| `CR` | 可新增、查询，不允许编辑和删除 |
| `R` | 只读列表/详情 |
| `R+A` | 只读，加一个或多个业务动作/状态流转 |
| `R+U(action)` | 只允许通过指定业务动作更新，不允许通用编辑 |

实现时必须以现有 Controller、DTO、Service 和 Prisma 模型为准。本文档中的路由为相对 API 路径，前端应继续使用项目已有的 `request`、`api` 或 `tenantApi` 封装，不要在页面中硬编码后端地址。

## 2. 给大模型的执行协议

当大模型根据本文档实现或修改一个模块时，按以下顺序执行：

1. 先读取对应的前端路由、页面配置、API 文件，再读取后端 Controller、DTO、Service 和实体模型；若本文档与代码冲突，以代码为准，并在交付说明中指出冲突。
2. 先实现查询链路，再实现表单校验，最后实现新增、编辑、删除或状态动作；每一步都要复用已有请求封装、表格、分页、弹窗、权限指令和消息提示。
3. 页面按钮必须同时满足“路由可访问”和“按钮权限可用”。无权限时隐藏按钮，不以点击后返回 403 作为正常交互。
4. 所有请求都必须携带当前租户上下文，并验证租户隔离；禁止通过前端传入的 `tenantId` 绕过后端租户上下文。
5. 金额用十进制字符串或项目现有金额类型处理，表单展示保留两位小数；禁止使用二进制浮点数做金额比较或累加。
6. 时间字段使用 ISO 8601 字符串传输，提交前校验开始时间早于结束时间；列表按用户本地时区格式化，原始值仍保留。
7. 库存、支付、退款、订单、日志、余额属于不可随意删除的事实或账务数据。没有 DELETE 接口时，不得为了“补齐 CRUD”自行增加删除接口，必须使用业务状态动作或只读页面。
8. 关联字段优先使用带搜索的选择器，并从已有查询接口加载名称；只有在接口尚未提供选择器数据时才临时使用 ID 输入，同时在实现说明中标记为待优化。
9. 新增、编辑、删除、审核、发货、收货、退款、余额调整等成功后必须刷新列表；如果是状态动作，要刷新行状态并禁用不适用的动作。
10. 提交错误需要展示后端返回的业务错误信息；网络错误、401、403、409、422 至少要有可理解的提示。
11. 每个页面至少补充：正常列表、空列表、分页、无权限、表单校验失败、重复提交、接口失败、状态动作成功/失败等验收场景。
12. 实现完成后执行前端类型检查和生产构建；后端改动执行相关 Jest 测试，并至少用一个真实租户完成 HTTP 链路验证。

## 3. 当前菜单与排序

当前主菜单按业务流程排序如下：

1. 首页 `/dashboard`
2. 商品中心 `/catalog`
3. 库存与采购 `/supply`
4. 销售履约 `/sales`
5. 商城营销 `/mall-admin`
6. 系统管理 `/system`

菜单图标定义在 `backend/prisma/seed.ts`。新增菜单时必须同时补齐 `name`、`path`、`icon`、`order`、`permission`，并执行幂等 seed 后在浏览器确认显示顺序和图标。

## 4. 通用页面与接口约定

### 4.1 通用列表

页面默认提供：关键词/条件查询、重置、刷新、表格、分页、列展示、空状态和错误提示。分页参数统一使用：

```ts
{
  page: number,
  pageSize: number,
  // 业务筛选字段...
}
```

分页返回优先统一为：

```ts
{
  list: T[],
  total: number,
  page: number,
  pageSize: number
}
```

如果现有接口返回数组，页面适配层负责转换，不要修改已有后端返回格式来迁就单个页面。

### 4.2 通用表单

- 新增和编辑共用弹窗时，编辑必须回填详情接口返回值，而不是只用列表行的简化字段。
- 主键、创建人、更新时间、租户字段不允许由用户编辑。
- `required` 字段前端校验只是体验优化，后端 DTO 校验才是最终约束。
- `number` 输入提交前必须转换为数字；ID 必须是正整数；数量必须是正整数；金额必须满足 DTO 的最小值。
- 布尔值显式提交 `true/false`，不要使用空字符串。
- 删除前确认影响范围；删除成功后刷新列表。对于软删除资源，按钮文案应使用“停用/删除”，但要显示后端真实状态。

### 4.3 权限命名

页面路由权限通常是资源的 `:read`，按钮权限遵循：

```text
<resource>:create
<resource>:update
<resource>:delete
<resource>:<business-action>
```

系统日志、字典、用户、角色、菜单等按后端 Controller 中的精确权限字符串实现，不要根据页面名称猜测权限。

## 5. 模块总览

| 主菜单 | 页面 | 路由 | 能力 |
|---|---|---|---|
| 首页 | 工作台 | `/dashboard` | `R` |
| 商品中心 | 商品管理、计量单位、商品分类、品牌管理、仓库管理、供应商、商城客户、商城轮播、热门搜索 | `/catalog/*` | 见 6.1 |
| 库存与采购 | 库存余额、库存流水、采购单、采购入库、采购退货、库存调拨、库存盘点 | `/supply/*` | 见 6.2 |
| 销售履约 | 销售订单、发货管理、销售退货、支付记录、退款记录、打印模板、打印机、打印配置 | `/sales/*` | 见 6.3 |
| 商城营销 | 优惠券、优惠券兑换码、领券记录、客户余额、充值套餐、充值活动、充值订单、商品评价 | `/mall-admin/*` | 见 6.4 |
| 系统管理 | 用户、角色、菜单、系统配置、字典、操作审计、登录安全、上传记录 | `/system/*` | 见 6.5 |

## 6. 页面功能规格

### 6.1 商品中心

商品中心的基础资料是其他模块的引用源。删除前应检查关联单据；若后端只允许停用，则页面不得伪造硬删除。

#### 6.1.1 商品管理 `/catalog/products`

| 项目 | 规格 |
|---|---|
| 权限 | `product:read/create/update/delete`；商城开关使用 `product:update` |
| 接口 | `GET /products`、`GET /products/:id`、`POST /products`、`PATCH /products/:id`、`PATCH /products/:id/mall`、`DELETE /products/:id` |
| 能力 | `CRUD`，另有商城上下架/可售开关动作 |
| 必填字段 | `name`、`spuCode`、`categoryId`、`unitId`、至少一个 SKU 的 `skuCode/costPrice/salePrice` |
| 可选字段 | `brandId`、`description`、`mainImage`、`detail`、`images[]`、`specTemplate`、`isEnabled`、`mallEnabled` |
| SKU 字段 | `skuCode`、`specs` 对象、`costPrice`、`salePrice`、`marketPrice`、`image`、`barcode`、`weight`、`volume`、`isDefault`、`sort` |
| 页面动作 | 新增、编辑、删除、商城启用/停用；SKU 至少保留一个默认 SKU，价格不可小于 0 |
| 关联选择 | 分类、品牌、计量单位使用对应基础资料接口加载名称 |

列表至少展示商品名称、SPU 编码、分类、品牌、单位、商城状态、启用状态和 SKU 数量；编辑时必须支持 SKU 明细，而不是只编辑商品主表。

#### 6.1.2 计量单位 `/catalog/units`

| 项目 | 规格 |
|---|---|
| 权限/接口 | `unit:read/create/update/delete`；`GET/POST/PATCH/DELETE /units` |
| 能力 | `CRUD` |
| 字段 | `name` 必填；`code` 必填且唯一；`sort` 非负整数；`isEnabled` |
| 列表 | 名称、编码、排序、启用状态 |
| 规则 | 被商品或 SKU 引用后，优先停用而非删除；编码重复显示后端错误 |

#### 6.1.3 商品分类 `/catalog/categories`

| 项目 | 规格 |
|---|---|
| 权限/接口 | `category:read/create/update/delete`；`GET/POST/PATCH/DELETE /categories` |
| 能力 | `CRUD`，树形父子关系 |
| 必填字段 | `name`、`code` |
| 可选字段 | `parentId`、`subtitle`、`remark`、`sort`、`mallRecommend`、`mallRecommendSort`、`icon`、`image`、`isEnabled` |
| 页面规则 | `parentId` 只能选择其他有效分类；禁止选择自身或后代；列表支持树/层级展示 |

#### 6.1.4 品牌管理 `/catalog/brands`

| 项目 | 规格 |
|---|---|
| 权限/接口 | `brand:read/create/update/delete`；`GET/POST/PATCH/DELETE /brands` |
| 能力 | `CRUD` |
| 字段 | `name` 必填；`logo`、`description`、`sort`、`isEnabled` 可选 |
| 页面规则 | 支持图片预览；被商品引用时删除需显示后端拒绝原因或改为停用 |

#### 6.1.5 仓库管理 `/catalog/warehouses`

| 权限/接口 | `warehouse:read/create/update/delete`；`GET/POST/PATCH/DELETE /warehouses` |
|---|---|
| 能力 | `CRUD` |
| 字段 | `name`、`code` 必填；`address`、`contact`、`phone`、`isDefault`、`isEnabled` 可选 |
| 规则 | 默认仓库最多一个；仓库已有库存或单据时禁止危险删除；采购、调拨、盘点和发货均引用仓库 |

#### 6.1.6 供应商 `/catalog/suppliers`

| 权限/接口 | `supplier:read/create/update/delete`；`GET/POST/PATCH/DELETE /suppliers` |
| 能力 | `CRUD` |
| 字段 | 必填 `name`、`code`；可选 `contact`、`phone`、`email`、`address`、`bankName`、`bankAccount`、`taxNo`、`creditLimit`、`period`、`remark` |
| 规则 | 邮箱格式、金额非负；被采购单引用时优先停用 |

#### 6.1.7 商城客户 `/catalog/customers`

| 权限/接口 | `customer:read/create/update/delete`；`GET/POST/PATCH/DELETE /customers` |
| 能力 | `CRUD` |
| 字段 | 必填 `name`、`code`；可选 `type`=`INDIVIDUAL|COMPANY`、`contact`、`phone`、`email`、`address`、`creditLimit`、`period`、`remark` |
| 规则 | 客户存在订单、余额、领券或评价时不得直接硬删除；手机号和邮箱按后端唯一性规则处理 |

#### 6.1.8 商城轮播 `/catalog/banners`

| 权限/接口 | `banner:read/create/update/delete`；`GET/POST/PATCH/DELETE /banners` |
|---|---|
| 能力 | `CRUD` |
| 字段 | 必填 `title`、`image`；可选 `tag`、`subtitle`、`jumpEnabled`、`jumpPath`、`sort`、`remark`、`isEnabled` |
| 规则 | `jumpEnabled=true` 时 `jumpPath` 必填；图片展示预览；按 `sort` 升序展示 |

#### 6.1.9 热门搜索 `/catalog/hot-searches`

| 权限/接口 | `mall-hot-search:read/create/update/delete`；`GET/POST/PATCH/DELETE /mall-hot-searches` |
| 能力 | `CRUD` |
| 字段 | `keyword` 必填；`sort` 非负整数；`isEnabled` |
| 列表 | 关键词、搜索次数、排序、启用状态 |

### 6.2 库存与采购

库存模块必须通过后端事务产生库存流水。采购、入库、退货、调拨、盘点不是普通资源编辑，页面只能创建单据并执行允许的状态动作。

#### 6.2.1 库存余额 `/supply/inventories`

| 项目 | 规格 |
|---|---|
| 权限/接口 | `inventory:read`；`GET /inventories` |
| 能力 | `R` |
| 筛选 | `skuId`、`warehouseId`、分页 |
| 展示 | SKU、仓库、总数量 `quantity`、锁定数量 `locked`、可用数量 `available` |
| 禁止 | 不提供新增、编辑、删除按钮；库存调整必须从盘点单或其他业务单据发起 |

#### 6.2.2 库存流水 `/supply/inventory-logs`

| 权限/接口 | `inventory:read`；`GET /inventory-logs` |
|---|---|
| 能力 | `R` |
| 展示 | 业务单号 `bizNo`、流水类型 `type`、SKU、仓库、变动数量、变动后数量、时间 |
| 规则 | 只读、支持按 SKU/仓库/业务单号/类型筛选；不得编辑或删除流水 |

#### 6.2.3 采购单 `/supply/purchases`

| 权限/接口 | `purchase:read/create/approve`；`GET /purchases`、`POST /purchases`、`POST /purchases/:id/approve` |
| 能力 | `CR+A`，不是通用 `CRUD` |
| 新增字段 | `supplierId`、`warehouseId`、`items[]` 必填；`discount`、`remark` 可选 |
| 明细字段 | `skuId`、`quantity` 必填且为正整数；`price` 可选且非负 |
| 动作 | `PENDING -> approve -> APPROVED`；只有待审核单允许审核 |
| 禁止 | 不提供 PATCH/DELETE；已审核单不能回写金额或明细 |

#### 6.2.4 采购入库 `/supply/purchase-receipts`

| 权限/接口 | `purchase-receipt:read/create/confirm`；`GET/POST /purchase-receipts`、`POST /purchase-receipts/:id/confirm` |
| 能力 | `CR+A` |
| 新增字段 | `purchaseId`、`items[]`；`remark` 可选 |
| 明细字段 | `skuId`、`quantity` 正整数；可带 `price` |
| 动作 | `PENDING -> confirm -> COMPLETED`；确认成功后增加库存并写流水 |
| 禁止 | 不提供通用编辑/删除；确认需防重复提交 |

#### 6.2.5 采购退货 `/supply/purchase-returns`

| 权限/接口 | `purchase-return:read/create/approve/complete`；`GET/POST /purchase-returns`、`POST /:id/approve`、`POST /:id/complete` |
| 能力 | `CR+A` |
| 新增字段 | `receiptId`、`items[]`；`remark` 可选 |
| 动作 | `PENDING -> approve -> APPROVED -> complete -> COMPLETED`；完成后扣减库存 |
| 禁止 | 不提供 PATCH/DELETE；完成后不可重复扣库存 |

#### 6.2.6 库存调拨 `/supply/transfers`

| 权限/接口 | `transfer:read/create/out/in`；`GET/POST /transfers`、`POST /:id/out`、`POST /:id/in` |
| 能力 | `CR+A` |
| 新增字段 | `fromId`、`toId`、`items[]` 必填；`remark` 可选 |
| 动作 | `PENDING -> out -> OUT -> in -> COMPLETED`；出库扣减来源仓库，入库增加目标仓库 |
| 规则 | 来源仓库不得等于目标仓库；出库前校验可用库存；不允许通用编辑/删除 |

#### 6.2.7 库存盘点 `/supply/adjustments`

| 权限/接口 | `adjustment:read/create/approve/complete`；`GET/POST /adjustments`、`POST /:id/approve`、`POST /:id/complete` |
| 能力 | `CR+A` |
| 新增字段 | `warehouseId`、`items[]`；`remark` 可选 |
| 明细字段 | `skuId`、`actualQty`，实际数量允许为 0 |
| 动作 | `PENDING -> approve -> APPROVED -> complete -> COMPLETED`；完成按实际数修正库存并写流水 |
| 禁止 | 不提供通用编辑/删除；完成动作必须幂等 |

### 6.3 销售履约

#### 6.3.1 销售订单 `/sales/orders`

| 项目 | 规格 |
|---|---|
| 权限/接口 | `order:read/create/confirm/cancel`；`GET /orders`、`GET /orders/:id`、`POST /orders`、`POST /orders/:id/confirm`、`POST /orders/:id/cancel` |
| 能力 | `CR+A` |
| 新增字段 | `customerId`、`items[]` 必填；`discount`、`freight`、收货人/电话/地址、`customerAddressId`、`remark` 可选 |
| 明细字段 | `skuId`、`warehouseId`、`quantity` 正整数；`price` 非负 |
| 动作 | `PENDING -> confirm -> CONFIRMED`；待处理或已确认单按后端规则允许取消 |
| 规则 | 确认时执行库存预占；取消时释放预占；不允许通用编辑/删除 |

#### 6.3.2 发货管理 `/sales/shipments`

| 权限/接口 | `shipment:read/create/ship/cancel/receive`；`GET/POST /shipments`、`POST /:id/ship`、`POST /:id/cancel`、`POST /:id/receive` |
| 能力 | `CR+A` |
| 新增字段 | `orderId`、`warehouseId`、`items[]` 必填；`logisticsCompany`、`trackingNo`、`remark` 可选 |
| 明细字段 | `orderItemId`、`quantity` 正整数 |
| 动作 | `PENDING -> ship -> SHIPPED -> receive -> RECEIVED`；待处理可取消 |
| 规则 | 发货量不得超过订单剩余量；发货和收货只能执行一次；不提供 PATCH/DELETE |

#### 6.3.3 销售退货 `/sales/sale-returns`

| 权限/接口 | `sale-return:read/create/approve/complete`；`GET/POST /sale-returns`、`POST /:id/approve`、`POST /:id/complete` |
| 能力 | `CR+A` |
| 新增字段 | `shipmentId`、`items[]`；`remark` 可选 |
| 明细字段 | `shipmentItemId`、`quantity` 正整数 |
| 动作 | `PENDING -> approve -> APPROVED -> complete -> COMPLETED`；完成后按业务规则回补库存 |
| 禁止 | 不提供通用编辑/删除；数量不能超过可退数量 |

#### 6.3.4 支付记录 `/sales/payments`

| 权限/接口 | `payment:read/create/complete`；`GET /payments`、`POST /payments`、`POST /payments/:id/complete` |
| 能力 | `CR+A` |
| 字段 | `type`=`RECEIPT|PAYMENT`、`bizType`、`amount>=0.01`、`method`=`CASH|BANK|ALIPAY|WECHAT|CREDIT|BALANCE`；`orderId`/`purchaseId`、`remark` 可选 |
| 动作 | `PENDING -> complete`；完成时可提交 `thirdTradeNo` 和 `payload` |
| 规则 | 支付记录不可编辑/删除；金额、业务类型和关联单据创建后不可变 |

#### 6.3.5 退款记录 `/sales/payment-refunds`

| 权限/接口 | `payment-refund:read`，创建/提交使用 `order:refund`；`GET/POST /payment-refunds`、`POST /:id/submit`、`POST /:id/complete` |
| 能力 | `CR+A` |
| 字段 | `paymentId`、`amount>=0.01` 必填；`reason` 可选 |
| 动作 | 新建后 `PROCESSING`；微信等第三方退款先 `submit`，回调/人工完成使用 `complete`；现金、银行、支付宝、授信、余额可按支持方式完成 |
| 规则 | 退款金额不得超过可退金额；不可编辑/删除；接口调用必须幂等 |

#### 6.3.6 打印模板 `/sales/print-templates`

| 权限/接口 | `print-template:read/create/update/delete`；`GET/POST/PATCH/DELETE /print-templates` |
| 能力 | `CRUD` |
| 字段 | `name`、`bizType`、`content` 必填；`paperWidth` 0.01–50、`paperHeight` 0.01–300；`description`、`sort`、`isEnabled` 可选 |
| 规则 | `content` 必须是合法 JSON 对象；删除前检查打印配置引用；支持预览和启用状态 |

#### 6.3.7 打印机 `/sales/printers`

| 权限/接口 | `printer:read/create/update/delete`；`GET/POST/PATCH/DELETE /printers` |
| 能力 | `CRUD` |
| 字段 | `name`、`device` 必填；`remark` 可选；列表展示 `isEnabled` |
| 规则 | 编辑设备信息前展示影响的打印配置；删除失败时显示后端关联约束 |

#### 6.3.8 打印配置 `/sales/printer-configs`

| 权限/接口 | `printer-config:read/create/update/delete`；`GET/POST/PATCH/DELETE /printer-configs` |
| 能力 | `CRUD` |
| 字段 | `name` 必填；`templateId`、`printerId`、`copies` 为正整数；`orientation` 限制为 `0/90/180/270`；可选 `gapType`、`paperType`、`printSpeed`、`printDarkness`、`printMode`、`isDefault`、`isEnabled`、`remark` |
| 规则 | 模板和打印机使用选择器；默认配置最多一个；删除不会删除模板或打印机 |

### 6.4 商城营销

营销资源中的优惠券、充值套餐、充值活动支持维护；兑换码、领券记录、充值订单、评价主要是记录和业务动作。

#### 6.4.1 优惠券 `/mall-admin/coupons`

| 权限/接口 | `coupon:read/create/update/delete`；`GET/POST/PATCH/DELETE /mall-admin/coupons` |
|---|---|
| 能力 | `CRUD`，删除按软删除/停用处理 |
| 必填字段 | `name`、`code`、`type`=`CASH|DISCOUNT|INSTANT_REDUCTION`、`thresholdAmount`、`discountAmount`、`startTime`、`endTime` |
| 可选字段 | `discountRate` 1–100、`maxDiscountAmount`、`totalCount`、`perLimit`、`claimStartTime`、`claimEndTime`、`isPublic`、`isEnabled`、`description`、`sort` |
| 规则 | `startTime < endTime`；折扣券校验折扣率/封顶金额；已领取或已使用的券不能物理删除 |

#### 6.4.2 优惠券兑换码 `/mall-admin/coupon-exchange-codes`

| 权限/接口 | `coupon:read/create`；`GET/POST /mall-admin/coupon-exchange-codes` |
|---|---|
| 能力 | `CR`；不允许编辑/删除 |
| 字段 | `couponId`、`count` 1–10000 必填；`expiresAt` 可选 |
| 规则 | 只允许为租户内有效优惠券批量生成兑换码；生成后展示数量和结果，不在页面直接修改单个码 |

#### 6.4.3 领券记录 `/mall-admin/coupon-receives`

| 权限/接口 | `coupon:read`；`GET /mall-admin/coupon-receives` |
| 能力 | `R` |
| 展示 | `couponId`、`customerId`、`status`、`source`、`validTo`、领取/使用时间、关联订单 |
| 禁止 | 不允许新增、编辑、删除；状态由领券、用券和过期流程产生 |

#### 6.4.4 客户余额 `/mall-admin/balance-accounts`

| 权限/接口 | 查询 `balance:read`；调整 `balance:update`；`GET /mall-admin/balance-accounts`、`POST /mall-admin/balance-adjustments` |
| 能力 | `R+A`，不是通用 CRUD |
| 调整字段 | `customerId`、`amount`、`operationKey`、`reason` 必填；`reason` 最长 300，`operationKey` 最长 100 |
| 规则 | 金额允许正负但不能造成非法余额；`operationKey` 必须幂等；所有调整写入余额流水/审计；不允许直接编辑余额表记录 |

#### 6.4.5 充值套餐 `/mall-admin/recharge-packages`

| 权限/接口 | `recharge-package:read/create/update/delete`；`GET/POST/PATCH/DELETE /mall-admin/recharge-packages` |
|---|---|
| 能力 | `CRUD`，删除为软删除 |
| 字段 | `name`、`rechargeAmount>=0.01`；`bonusAmount>=0`、`tag`、`description`、`remark`、`isEnabled`、`sort`、`activityIds[]` 可选 |
| 规则 | `activityIds` 必须属于当前租户；套餐被充值订单引用后不物理删除，只能停用 |

#### 6.4.6 充值活动 `/mall-admin/recharge-activities`

| 权限/接口 | `recharge-activity:read/create/update/delete`；`GET/POST/PATCH/DELETE /mall-admin/recharge-activities` |
|---|---|
| 能力 | `CRUD`，删除为软删除 |
| 字段 | `name` 必填；`bonusAmount>=0`、`tag`、`description`、`startTime`、`endTime`、`firstRechargeOnly`、`remark`、`isEnabled`、`sort` 可选 |
| 规则 | 有起止时间时必须开始早于结束；页面要显示进行中/未开始/已结束；已产生充值订单后只能停用或编辑非结算字段 |

#### 6.4.7 充值订单 `/mall-admin/recharge-orders`

| 权限/接口 | `balance:read`；`GET /mall-admin/recharge-orders` |
| 能力 | `R` |
| 展示 | `rechargeNo`、`customerId`、充值金额、赠送金额、支付方式、状态、时间 |
| 禁止 | 不允许新增、编辑、删除；订单由商城充值流程生成 |

#### 6.4.8 商品评价 `/mall-admin/reviews`

| 权限/接口 | `review:read/audit/reply`；`GET /mall-admin/reviews`、`PATCH /mall-admin/reviews/:id/audit`、`POST /mall-admin/reviews/:id/approve`、`POST /mall-admin/reviews/:id/reject`、`PATCH /mall-admin/reviews/:id/reply` |
|---|---|
| 能力 | `R+A` |
| 审核 | 状态为 `APPROVED/REJECTED/HIDDEN`；只允许对处于可审核状态的评价执行审核 |
| 回复 | `{ content: string }`，长度 1–1000；需要 `review:reply` |
| 禁止 | 管理端不创建或删除评价；评价由商城用户提交 |

### 6.5 系统管理

#### 6.5.1 工作台 `/dashboard`

能力为 `R`。展示当前租户业务概览和快捷入口，不提供业务数据的新增、编辑、删除。所有统计卡片必须遵守租户和权限范围，点击快捷入口前检查目标页面权限。

#### 6.5.2 用户管理 `/system/users`

| 项目 | 规格 |
|---|---|
| 权限/接口 | `system:user:view/create/update/delete/batch-delete/assign-roles`；`POST/GET /users`、`GET/PATCH /users/me`、`GET/PATCH/DELETE /users/:id`、`PATCH /users/:id/password`、`DELETE /users/batch`、`GET/PATCH /users/:id/roles`、`GET /users/:id/menus` |
| 能力 | `CRUD`，另有角色分配和密码重置 |
| 创建字段 | `username` 最少 3 位、`password` 最少 6 位；`email`、`avatarUrl`、`name` 可选 |
| 编辑字段 | `email`、`avatarUrl`、`name`；密码使用独立重置接口 |
| 规则 | 用户名不可修改；删除当前登录用户需阻止或二次确认；批量删除使用 `{ ids: number[] }`；角色分配使用角色 ID 列表 |

#### 6.5.3 角色管理 `/system/roles`

| 权限/接口 | `system:role:view/create/update/delete/batch-delete/assign-menus`；`GET/POST/PATCH/DELETE /roles`、`GET/PATCH /roles/:id/menus` |
| 能力 | `CRUD`，另有菜单授权 |
| 字段 | `name`、`code` 最少 2 位；`description`、`menuIds[]` 可选 |
| 规则 | 角色编码不可与租户内其他角色重复；删除有用户绑定的角色时提示影响；授权保存后刷新当前用户权限或要求重新登录 |

#### 6.5.4 菜单管理 `/system/menus`

| 权限/接口 | `system:menu:view/create/update/delete/batch-delete`；`GET /menus?format=tree|flat`、`GET /menus/:id`、`POST /menus`、`PATCH /menus/:id`、`DELETE /menus/:id`、`DELETE /menus/batch` |
| 能力 | `CRUD`，树形维护 |
| 字段 | `code`、`name` 必填；`path`、`icon`、`component`、`redirect`、`permission`、`parentId`、`order`、`hidden`、`type`=`menu|button|iframe`、`isEnabled`、`defaultGranted` 可选 |
| 规则 | 菜单类型决定哪些字段可填；禁止父子循环；删除父菜单前处理子菜单；排序修改后重新加载侧边栏 |

#### 6.5.5 系统配置 `/system/settings`

| 权限/接口 | `system:setting:view/update`；`GET /system-settings`、`GET /system-settings/category/:category`、`POST /system-settings` |
| 能力 | `CRU`（后端以 key/category upsert 为主） |
| 字段 | `key`、`category`、`name` 必填；`value` 为 JSON 对象；`description` 可选 |
| 规则 | 保存时使用 upsert，不重复创建相同 `category+key`；敏感配置不在列表直接明文展示；小程序/支付相关设置需要脱敏显示和二次确认 |

#### 6.5.6 字典管理 `/system/dictionaries`

| 项目 | 规格 |
|---|---|
| 类型接口 | `GET/POST/PATCH/DELETE /dictionaries/types`、`GET /dictionaries/types/:id` |
| 字典项接口 | `GET /dictionaries/types/:id/items`、`GET /dictionaries/code/:code/items`、`POST/PATCH/DELETE /dictionaries/items` |
| 权限 | 类型：`system:dictionary:view/create/update/delete`；字典项：`system:dictionary:item:create/update/delete` |
| 能力 | 类型和字典项均为 `CRUD`；页面左侧类型、右侧项联动 |
| 类型字段 | `name`、`code`；`sort` 0–9999；`isEnabled`、`description` |
| 项字段 | `typeId`、`label`、`value`；`color`、`sort` 0–9999、`isEnabled`、`remark` 可选 |
| 规则 | 类型编码不可重复；删除类型前必须无字典项或先处理字典项；业务下拉框只加载启用项 |

#### 6.5.7 操作审计 `/system/logs/operations`

| 权限/接口 | `system:audit:view`；`GET /system-logs/operations`、`GET /system-logs/operations/:id` |
| 能力 | `R` |
| 筛选 | 时间范围、用户、模块、HTTP 方法、路径、状态码、动作、`requestId`、`traceId` |
| 展示 | 操作人、动作、模块、目标、成功状态、请求路径、状态码、耗时、前后值/diff、关联 ID、时间 |
| 禁止 | 审计日志不允许编辑或删除；详情中的 JSON 只读格式化展示 |

#### 6.5.8 登录安全 `/system/logs/logins`

| 权限/接口 | `system:login-log:view`；`GET /system-logs/logins`、`GET /system-logs/logins/:id` |
| 能力 | `R` |
| 筛选 | 时间范围、用户、类型 `LOGIN/LOGOUT/REFRESH/REGISTER/LOCK/UNLOCK/RISK_REJECTED`、成功状态、`requestId`、`traceId` |
| 展示 | 用户、事件类型、成功状态、IP、User-Agent、失败消息/原因、关联 ID、时间 |
| 禁止 | 不允许编辑或删除登录日志 |

#### 6.5.9 上传记录 `/system/upload-records`

| 权限/接口 | `system:upload-record:view`；`GET /upload-records` |
| 能力 | `R` |
| 筛选/展示 | 分页、用户、模块、关联 ID、状态；原文件名、存储名、bucket/objectKey、URL、MIME、大小、request/trace ID、创建时间 |
| 禁止 | 不在该页面删除对象或修改上传结果；对象清理由存储策略和后端任务负责 |

#### 6.5.10 扩展日志能力

当前系统日志路由还提供下列后端能力；若菜单或可见页面开放，应按 `R+A` 实现，不要按通用 CRUD 实现：

| 能力 | 接口 | 权限 | 动作 |
|---|---|---|---|
| API 访问日志 | `GET /system-logs/access`、`GET /:id` | `system:access-log:view` | 只读 |
| 异常日志 | `GET /system-logs/errors/backend|frontend`、`GET /:source/:id` | `system:error-log:view` | `PATCH /:source/:id/status`，`system:error-log:process` |
| 任务日志 | `GET /system-logs/jobs`、`GET /:id` | `system:job-log:view` | 只读 |
| 告警事件 | `GET /system-logs/alerts`、`GET /:id` | `system:alert:view` | `PATCH /:id/acknowledge`，`system:alert:ack` |
| 日志归档 | `GET /system-logs/archives`、`GET /:id`、下载 | `system:log-archive:view` | staging/merge 恢复，`system:log-archive:manage` |
| 日志导出 | `POST /system-logs/exports`、查询/下载 | `system:log-export` | 异步任务，不是直接下载 |

## 7. 跨模块业务流程

### 7.1 商品到采购库存

```text
计量单位/分类/品牌/仓库/供应商
        ↓
商品 + SKU
        ↓
采购单 PENDING
        ↓ approve
采购单 APPROVED
        ↓ 创建采购入库
采购入库 PENDING
        ↓ confirm
库存增加 + 库存流水
```

### 7.2 销售履约到售后

```text
客户 + 商品 SKU + 仓库
        ↓
销售订单 PENDING
        ↓ confirm
库存预占，订单 CONFIRMED
        ↓
发货单 PENDING → ship → SHIPPED → receive → RECEIVED
        ↓
支付记录/退款记录、销售退货
```

实现任何一个流程节点时，都要在 UI 上展示前置单据、可用动作、当前状态和失败原因；不要让用户通过编辑状态字段绕过状态机。

### 7.3 营销与余额

优惠券由优惠券定义产生兑换码或领券记录；充值套餐/活动影响充值订单；余额调整必须使用幂等 `operationKey`。管理端页面不得直接修改领券记录、充值订单或余额余额字段。

## 8. 推荐实现计划

### 阶段 0：建立实现基线

任务：

- 固化本文档中的路由、接口、字段和状态动作清单。
- 清点现有 `frontend/src/views/catalog/resource.vue` 通用页面，对不支持通用编辑/删除的单据页面显式设置 `canEdit=false`、`canDelete=false`。
- 为关联 ID 字段准备统一的远程选择器组件和错误处理组件。
- 建立每个资源的 API 类型、表单类型、列表类型，禁止页面内大量使用 `any`。

交付物：接口映射表、资源配置类型、通用分页/错误/权限行为、测试数据说明。

验收：所有菜单可打开；无权限菜单不显示；列表请求不跨租户；错误信息可见。

### 阶段 1：系统管理

任务：按用户、角色、菜单、系统配置、字典、日志、上传记录顺序实现；先完成基础权限，再完成审计和只读详情。

交付物：用户/角色授权闭环、菜单树维护、配置 upsert、字典类型-字典项联动、操作审计和登录安全查询。

验收：创建用户并分配角色后权限生效；菜单树排序和图标正确；审计日志能追踪新增/修改/删除/授权操作；日志页面没有误显示编辑删除按钮。

### 阶段 2：商品中心

任务：先完成单位、分类、品牌、仓库、供应商、客户，再完成商品 SKU，最后完成轮播和热门搜索。

交付物：基础资料 CRUD、引用选择器、商品主表+SKU 编辑、图片预览、启停/排序。

验收：商品可引用基础资料；重复编码被拒绝；分类不产生环；商品至少存在有效 SKU；下游页面可以选择有效 SKU/仓库/供应商/客户。

### 阶段 3：库存与采购

任务：实现库存余额和流水只读查询；再实现采购单、采购入库、采购退货、调拨、盘点的创建和状态动作。

交付物：明细行编辑器、状态动作按钮、动作前置条件展示、重复提交保护、库存刷新和流水追踪。

验收：采购入库确认增加库存；退货/调拨/盘点正确产生库存变化和流水；非法状态动作被隐藏或拒绝；不存在通用删除库存单据按钮。

### 阶段 4：销售履约与支付

任务：实现订单创建/确认/取消，再接发货、收货、销售退货；支付和退款最后接入，并保留第三方回调字段和幂等提示。

交付物：订单明细、库存预占释放、履约状态机、支付/退款只读事实列表、现金/银行等人工完成动作、微信第三方动作状态展示。

验收：订单确认预占库存，取消释放；发货量不能超卖；退款不超可退金额；支付/退款动作不能重复造成重复记账。

### 阶段 5：打印能力

任务：实现打印模板、打印机、打印配置 CRUD；补充模板 JSON 校验、预览、默认配置互斥和关联选择器。

交付物：模板编辑器/JSON 预览、打印机和配置管理、启停和默认配置。

验收：模板与打印机可被配置正确引用；无效 JSON 和非法纸张尺寸不能提交；删除被引用资源时有明确提示。

### 阶段 6：商城营销

任务：实现优惠券、兑换码、领券记录；再实现余额调整、充值套餐、充值活动、充值订单、评价审核/回复。

交付物：营销资源 CRUD、批量兑换码生成、余额幂等调整、只读记录、评价审核和回复。

验收：时间窗口和金额规则有效；兑换码数量限制有效；同一 `operationKey` 重试不会重复调整余额；评价只能审核/回复，不能伪造创建或删除。

### 阶段 7：联调、回归和迁移验收

任务：

- 使用两个租户验证所有列表、详情、关联选择器和状态动作的隔离性。
- 执行前端 `vue-tsc`、生产构建；执行后端全量 Jest 或受影响测试集。
- 通过外部浏览器按菜单顺序逐页测试：打开、搜索、分页、创建、编辑、删除/停用、业务动作、错误场景。
- 对照 `MIGRATION_PROGRESS.md`，区分本地已完成能力和依赖真实商户/微信凭据/预发布环境的待验证能力。

交付物：页面验收记录、接口链路记录、权限矩阵、已知问题清单、迁移阻塞项。

## 9. 页面验收清单

每个可维护页面都必须逐项验证：

- [ ] 路由、菜单名称、菜单图标和主菜单排序正确。
- [ ] 有权限可进入，无权限被隐藏或跳转；按钮权限与后端权限一致。
- [ ] 首次加载、刷新、关键词/条件查询、重置、分页和空状态正常。
- [ ] 新增表单字段、类型、必填、范围、枚举、时间和关联选择器正确。
- [ ] 编辑回填详情；不可编辑字段不会提交。
- [ ] 删除/停用有确认提示，并按后端软删除/关联约束处理。
- [ ] 业务单据只显示当前状态允许的动作，动作成功后刷新状态。
- [ ] 重复提交、并发操作、409/422/403/500 均有明确提示。
- [ ] 租户 A 看不到租户 B 的记录、关联 ID 或统计数据。
- [ ] 操作产生的审计日志、库存流水、支付/余额事实与页面结果一致。
- [ ] 类型检查、生产构建和相关后端测试通过。

## 10. 当前迁移状态与外部验证边界

根据 `MIGRATION_PROGRESS.md`，商品、库存采购、订单履约、商城营销和移动端的本地验收基础已具备；真正商户凭据、微信真实回调、预发布 ETL/对象存储迁移仍属于外部环境验证项。大模型在本地实现页面时应完成可模拟的 HTTP 链路和错误处理，但不要伪造“真实微信支付/回调/预发布迁移已通过”的结论。

## 11. 参考源文件

- `MIGRATION_PROGRESS.md`：迁移阶段、测试和外部阻塞项。
- `frontend/src/router/index.ts`：前端页面路由和路由权限。
- `frontend/src/views/catalog/resource.vue`：通用资源 CRUD 页面行为。
- `frontend/src/api/catalog.ts`：商品、库存、采购、订单、营销资源 API 适配。
- `frontend/src/api/system-logs.ts`：系统日志查询、处理、归档和导出 API。
- `backend/src/domains/catalog/catalog.controller.ts`：商品中心接口和权限。
- `backend/src/domains/inventory/inventory.controller.ts`：库存与采购接口和状态动作。
- `backend/src/domains/fulfillment/fulfillment.controller.ts`：订单、履约、支付、退款和打印接口。
- `backend/src/applications/mall/mall-admin.controller.ts`、`mall.dto.ts`：商城营销管理接口和字段约束。
- `backend/src/domains/system-logs/*controller.ts`：系统日志接口和权限。
- `backend/prisma/seed.ts`：菜单名称、图标、排序和权限种子。

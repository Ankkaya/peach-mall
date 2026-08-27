# docker-demo 业务迁移方案

## 1. 目标与已确认决策

本项目以当前 `peach-mall` 为唯一目标基座，将 `docker-demo` 中已经实现的商城、进销存和小程序能力迁入，同时保留当前模板的 SaaS、多租户、平台管理、权限、日志、部署和可观测性能力。

已确认的核心决策：

- 目标系统使用 `TENANCY_MODE=multi`。
- `peach-mall` 是目标仓库，`docker-demo` 只作为业务行为和实现参考，不做仓库合并。
- 不覆盖 `peach-mall` 现有基础模块；同名基础能力以 `peach-mall` 实现为准。
- 业务按可运行的纵向切片分批迁移，不进行一次性目录复制。
- Prisma 以 `peach-mall` 当前 Schema 和迁移历史为起点，不复制旧项目的 migration 历史。
- `mobile` 纳入目标仓库，但在商城 API 契约稳定后再完成接口生成和联调。

## 2. Git 仓库关系

目标远程约定：

```text
origin   git@github.com:Ankkaya/peach-mall.git
upstream git@github.com:Ankkaya/plateform-template.git
```

分支建议：

- `main` 始终保持可构建、可迁移、可部署。
- 每个阶段使用独立分支，例如 `feat/migrate-catalog`、`feat/migrate-inventory`。
- `docker-demo` 保持只读参考，不直接 merge 或 rebase 到 `peach-mall`。
- 后续同步模板时从 `upstream` 按明确提交选择性合入，避免覆盖已经适配的业务代码。

## 3. 保留与迁移边界

### 3.1 保留 peach-mall 实现

以下基础能力不得用 `docker-demo` 的旧实现覆盖：

- 认证与管理端用户：`auth`、`users`
- RBAC 与菜单：`roles`、`menus`、`SystemMenu`、`TenantMenuGrant`、`RoleMenuGrant`
- SaaS 与平台控制台：租户、套餐、订阅、配额、平台账号和平台日志
- 系统能力：字典、系统设置、操作日志、登录日志、上传记录
- 基础设施：Prisma、Redis、MinIO、健康检查
- 横切能力：异常响应、请求上下文、操作审计、可观测性和隐私清洗
- Docker Compose、CI/CD、部署、回滚和监控配置

### 3.2 从 docker-demo 迁移

| 业务域 | 主要能力 |
| --- | --- |
| 商品中心 | 单位、分类、品牌、商品、SKU、商城商品信息、轮播图、热门搜索 |
| 供应链 | 供应商、仓库、库存、库存流水 |
| 采购 | 采购单、采购入库、采购退货 |
| 库存作业 | 调拨、盘点及其明细 |
| 销售履约 | 销售/商城订单、出库、销售退货 |
| 交易 | 支付、退款、余额账户、余额流水、充值订单 |
| 营销 | 优惠券、兑换码、领券记录、充值套餐和活动 |
| 商城用户 | Customer、地址、购物车、收藏、浏览记录、评价 |
| 外设 | 打印模板、打印机、打印机配置 |
| 商城应用层 | `applications/mall` 下的公开商城接口和业务编排 |
| 客户端 | `mobile` uni-app 小程序 |

旧项目中的 `auth`、`users`、`roles`、`menus`、`system-settings`、`system-logs` 和 `upload-records` 不直接迁移，只提取确实缺失的业务行为并适配新接口。

## 4. 多租户设计规范

### 4.1 租户归属

所有商城和进销存业务数据必须直接归属租户，包括明细表和流水表。不能只让聚合根带 `tenantId`，否则直接查询明细时容易绕过隔离。

每个租户业务模型至少满足：

```prisma
tenantId Int
tenant   Tenant @relation(fields: [tenantId], references: [id])

@@index([tenantId])
@@unique([tenantId, id])
```

自然唯一键必须改成租户内唯一，例如：

```prisma
@@unique([tenantId, code])
@@unique([tenantId, phone])
@@unique([tenantId, wechatOpenId])
```

父子关系优先使用带租户的组合外键，保证数据库层也无法建立跨租户关系：

```prisma
tenantId Int
orderId  Int
order    Order @relation(fields: [tenantId, orderId], references: [tenantId, id])
```

### 4.2 Prisma 隔离机制

新增业务模型时必须同步完成以下工作：

1. 将模型加入租户作用域白名单 `TENANT_SCOPED_MODELS`。
2. 扩展 `TenantRelationPolicy`，校验商品、仓库、客户、订单等跨模型关联。
3. 业务服务只使用租户作用域 Prisma 入口，禁止使用平台 bypass 客户端。
4. 为每个新模型增加租户架构测试和跨租户读写拒绝测试。
5. 唯一查询、批量更新、upsert 和嵌套写入都必须经过租户约束。

仅靠 Controller 或 DTO 中传入 `tenantId` 不构成隔离。业务 DTO 不允许接受客户端指定的数字 `tenantId`，租户只能来自可信请求上下文。

### 4.3 管理端租户识别

当前多租户模式使用 `x-tenant-id` 作为后备请求头。迁移期间保持现有模板行为：

- 登录前明确选择或解析租户。
- JWT 必须携带 `tenantId`，校验时必须与请求上下文一致。
- 管理端缓存键、令牌键和幂等键必须包含 `tenantId`。
- 平台控制台继续使用独立平台认证，不能复用租户管理端 Token。

### 4.4 小程序与公开商城接口

匿名商城接口同样需要租户上下文，不能让小程序长期直接提交可篡改的数字租户 ID。目标解析顺序建议为：

1. 微信登录和回调根据 `appid`/商户配置解析租户。
2. H5 根据绑定域名或公开的店铺编码解析租户。
3. 网关将解析结果写入内部可信租户上下文。
4. 登录后 Customer JWT 固化 `tenantId`，每次请求校验上下文一致。

以下入口没有普通用户请求头，必须显式恢复租户上下文：

- 微信支付和退款回调
- 延迟关闭订单、自动收货等定时任务
- 队列消费者和失败重试任务
- 库存或日志后台作业

支付回调应先通过不可伪造的商户号、AppID 或订单号查到租户，再进入该租户上下文处理；不能相信回调参数中的普通租户字段。

### 4.5 租户资源隔离

- MinIO 对象键使用 `tenants/{tenantId}/...` 前缀。
- Redis Key、分布式锁、幂等 Key 和限流 Key包含租户 ID。
- 商品、库存、优惠券、订单和支付编号至少保证租户内唯一；如对外展示需要全局唯一，可增加随机公共编号。
- 微信 AppID、商户号、支付证书等配置按租户管理，敏感值通过部署密钥或专用密钥存储注入，不以明文写入普通系统设置。
- 操作日志记录 `tenantId`，平台日志与租户日志继续分域。

## 5. 目标代码结构

沿用当前项目结构，不新增另一套应用基座：

```text
peach-mall/
├── backend/
│   ├── prisma/
│   └── src/
│       ├── applications/
│       │   └── mall/              # 小程序/H5 商城接口编排
│       ├── domains/               # 商品、库存、采购、订单等领域
│       ├── common/                # 保留当前模板实现
│       └── infrastructure/        # 保留当前模板实现
├── frontend/                      # 管理端
├── mobile/                        # uni-app 商城端
└── scripts/
    └── migration/                 # 后续的数据迁移和对账脚本
```

Customer 与后台 User 必须继续作为两类身份：

- `User`：租户管理端账号，使用 RBAC。
- `Customer`：商城消费者，使用独立 Token、Guard 和权限边界。

二者不能因为手机号相同而共用数据库身份或 Token 校验逻辑。

## 6. 分阶段迁移计划

### 阶段 0：基线与行为清单

目标：在搬代码前固定业务规则和验收口径。

- 确认 `peach-mall` 当前构建、测试和数据库迁移全部通过。
- 记录 `docker-demo` 的管理端页面、API、Prisma 模型和菜单权限清单。
- 为旧项目关键链路补充特征测试，记录当前输入、输出和库存/金额变化。
- 确认租户开通时需要初始化的默认菜单、角色、仓库和商城配置。
- 建立新旧字段映射和状态枚举映射表。

完成标准：基础测试绿色，关键业务规则形成可执行测试或明确验收用例。

### 阶段 1：商品与基础主数据

迁移顺序：

1. Unit
2. Category、Brand
3. Product、ProductSku
4. ProductMallInfo、ProductMallStat、ProductSkuMallInfo
5. Warehouse、Supplier、Customer
6. Banner、MallHotSearchKeyword

同步交付：

- Prisma Schema 和新 migration
- NestJS Domain、DTO、VO、权限校验
- 管理端 API、页面、路由
- `SystemMenu`、租户菜单授权和角色授权种子数据
- 跨租户隔离测试

完成标准：两个租户可以创建相同编码的商品，但彼此不能查询、修改或关联对方数据。

### 阶段 2：库存与采购

迁移顺序：

1. Inventory、InventoryLog
2. Purchase、PurchaseItem
3. PurchaseReceipt、PurchaseReceiptItem
4. PurchaseReturn、PurchaseReturnItem
5. Transfer、TransferItem
6. Adjustment、AdjustmentItem

必须保留的业务不变量：

- 库存不可变为负数。
- 入库、退货、调拨和盘点使用数据库事务。
- 库存余额与库存流水一致。
- SKU 成本按现有加权平均规则更新。
- 重复提交、重试或并发请求不能重复影响库存。
- 任意单据的商品、SKU、仓库和供应商必须属于同一租户。

完成标准：采购入库、采购退货、调拨、盘点四条链路均有事务和并发测试。

### 阶段 3：订单、履约与外设

迁移顺序：

1. Order、OrderItem
2. Shipment、ShipmentItem
3. SaleReturn、SaleReturnItem
4. Payment、PaymentRefund
5. PrintTemplate、Printer、PrinterConfig

重点验证：

- 下单、取消、发货、确认收货的状态机合法。
- 退款回调幂等，退款金额不能超过可退金额。
- 退货按旧业务规则回退库存和 SKU 成本。
- 订单与支付使用对外不可猜测的业务编号。
- 打印模板和打印机配置不能跨租户引用。

完成标准：从下单到退款/退货的完整链路通过集成测试，金额和库存对账一致。

### 阶段 4：商城和营销

迁移顺序：

1. CustomerAddress、Cart
2. Favorite、BrowseHistory
3. Review、ProductReviewStat
4. Coupon、CouponExchangeCode、CouponReceive
5. BalanceAccount、BalanceLog、BalanceRechargeOrder
6. MallRechargePackage、MallRechargeActivity
7. `applications/mall` 对外接口

重点验证：

- Customer 登录、刷新 Token 和微信登录均绑定租户。
- 购物车、地址、收藏、足迹只属于当前 Customer 和租户。
- 优惠券领取、兑换、核销和退回具备并发与幂等保护。
- 余额变动有不可篡改流水，余额与流水汇总可对账。
- 匿名商品接口也始终带有可信租户上下文。

完成标准：不同租户可独立配置商城并运营，各自 Customer、商品、优惠券和订单完全隔离。

### 阶段 5：mobile 小程序

- 将 `docker-demo/mobile` 迁入根目录 `mobile`，保留独立包配置。
- 删除遗留示例和未使用的 starter 页面、mock 与资源。
- 根据新后端 OpenAPI 重新生成类型和 API Definitions，不复制旧生成文件作为最终契约。
- 接入租户解析、Customer Token 刷新、统一 401 处理和错误响应。
- 完成首页、分类、搜索、商品详情、购物车、结算、支付、订单、优惠券、余额、地址、评价链路。
- 将微信开发、测试和生产 AppID/上传配置改为环境注入。
- 在 CI 中加入 type-check、lint、微信构建和上传 dry-run。

完成标准：至少一个测试租户完成微信登录到支付回调的端到端验收，并验证另一个租户的数据不可见。

### 阶段 6：数据迁移与切换

- 冻结旧库写入或安排明确停机窗口。
- 对源数据库、MinIO 和目标数据库做可恢复备份。
- 创建专用目标租户，将其 ID 作为迁移参数传入，不在脚本中硬编码 `1`。
- 按主数据、库存、单据、交易、商城用户的依赖顺序迁移。
- 保存旧 ID 到新 ID 的映射，确保所有外键可追踪。
- 对金额、库存、订单状态、优惠券和余额做迁移前后对账。
- 先在 staging 使用生产备份脱敏副本完整演练，再执行正式切换。
- 保留回滚窗口；回滚只切回旧应用和旧库，不反向写入已切换的数据。

完成标准：所有对账项一致，关键业务冒烟测试通过，回滚演练完成。

## 7. 数据迁移原则

不复制 `docker-demo/backend/prisma/migrations`。目标库只运行 `peach-mall` 新生成的 migration，旧数据通过一次性 ETL 转换。

建议为迁移脚本统一提供：

```text
SOURCE_DATABASE_URL
TARGET_DATABASE_URL
TARGET_TENANT_ID
DRY_RUN=true|false
```

脚本要求：

- 默认 dry-run，输出计划写入数量和异常数据，不修改目标库。
- 可重复执行，使用映射表、业务唯一键或显式幂等策略。
- 单批事务有大小上限，失败时可以从检查点继续。
- 日志不输出密码、Token、OpenID、手机号全文和支付敏感信息。
- 每类数据提供 count、sum 和关键状态分组对账结果。

重点对账项：

- 每租户商品、SKU、客户、供应商和仓库数量
- 每个 SKU/仓库库存余额与库存流水汇总
- 采购、订单、出入库、退货各状态数量
- 支付成功金额、退款金额和订单实付金额
- Customer 余额与 BalanceLog 汇总
- 优惠券发行、领取、使用和退回数量
- MinIO 文件记录与实际对象数量

## 8. 菜单与权限迁移

旧菜单不能直接写入租户 `Menu` 作为最终结果。业务功能应注册为平台维护的 `SystemMenu`，再通过：

```text
SystemMenu
  -> TenantMenuGrant（租户功能上限）
  -> RoleMenuGrant（租户角色授权）
```

权限命名统一采用 `资源:动作`，例如：

```text
product:read
product:create
product:update
inventory:read
inventory:adjust
purchase:approve
order:ship
order:refund
```

新建租户时，由租户初始化流程创建默认角色并授予套餐允许的商城/进销存菜单；不能依赖人工补数据库数据。

## 9. 测试门禁

每个迁移阶段至少包含：

- 单元测试：金额、状态机、成本和优惠规则。
- 服务集成测试：数据库事务、并发、幂等和回滚。
- 租户隔离测试：跨租户读取、唯一键、关联写入和批量操作。
- API 契约测试：管理端和小程序使用的请求/响应。
- 前端构建与类型检查。
- 核心业务 E2E：采购入库、商城下单、支付、发货、退款/退货。

禁止以降低或删除当前模板的安全、租户隔离、审计和可观测性测试来换取业务代码通过。

## 10. 主要风险及控制措施

| 风险 | 控制措施 |
| --- | --- |
| 直接复制覆盖新基础模块 | 严格执行保留/迁移边界，按领域人工适配 |
| 新模型未进入租户白名单 | 架构测试扫描所有含 `tenantId` 的 Prisma 模型 |
| 父子表跨租户关联 | 组合外键加关系策略双重校验 |
| 支付回调缺少租户头 | 根据可信 AppID、商户号或订单解析并恢复上下文 |
| 定时任务串租户 | 枚举活跃租户并分别进入租户上下文执行 |
| 库存和退款重复执行 | 数据库事务、状态条件更新、幂等键和唯一约束 |
| 旧数据状态不规范 | dry-run 报告、清洗规则、映射表和人工异常清单 |
| 小程序 API 类型过期 | 以后端 OpenAPI 为唯一来源重新生成 |
| 后续模板升级覆盖业务 | `upstream` 选择性合入并执行完整回归 |

## 11. 整体完成定义

迁移仅在以下条件全部满足时视为完成：

- 商城、采购、库存、销售、支付、退款和小程序核心功能均已迁入。
- 任意两个测试租户的数据、缓存、文件、配置和日志均无法串用。
- 管理端权限由 SystemMenu、租户授权和角色授权完整控制。
- 旧数据迁移脚本可 dry-run、可重跑、可对账、可审计。
- 核心金额与库存对账结果一致。
- 后端、管理端、mobile、租户隔离和部署测试全部通过。
- staging 完成完整迁移演练、业务验收和回滚演练。
- `main` 可从空数据库初始化并可通过现有部署流程发布。

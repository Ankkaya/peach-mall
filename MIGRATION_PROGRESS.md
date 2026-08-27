# 迁移进度台账

最后更新：2026-08-27（本轮验收同步）

本文件记录相对于 [MIGRATION_PLAN.md](./MIGRATION_PLAN.md) 的实际实现和验证状态。

口径说明：`已实现` 仅表示主要代码已落地；只有完成该阶段的集成验证、隔离验证、E2E 和交付物检查，才算阶段完成。本文中的“需最终回归”“需真实 E2E”均表示该阶段尚未完成验收，不能视为整体迁移完成。

## 当前进度快照

仓库内可独立执行的迁移实现、Stage 0–3 验收、Stage 4 双租户接口验收、mobile 构建门禁、ETL/对象 fixture 演练和部署/可观测性静态门禁均已完成。当前整体仍处于“staging 最终验收前”：需要脱敏生产备份、真实 MinIO 与微信支付环境、受保护上传凭据，以及部署后的故障注入和回滚窗口。

## 阶段状态

| 阶段 | 状态 | 当前证据 |
| --- | --- | --- |
| Stage 0 基线与行为清单 | 交付物与租户开通验收完成，staging 旧链路待回放 | `docs/migration/legacy-contract-inventory.md` 已固定旧模型、API、菜单、状态和对账口径；真实 PostgreSQL 租户开通默认数据验收已通过；staging 旧链路回放仍待执行 |
| Stage 1 商品与主数据 | 阶段验收完成 | `catalog` 域、租户白名单/关系策略、管理端路由和 migration 已加入；真实 PostgreSQL 双租户服务、公开商城读取及管理端 HTTP CRUD/隔离验收均已通过 |
| Stage 2 库存与采购 | 阶段验收完成 | 串行化库存 ledger、采购/入库/退货/调拨/盘点服务及单元测试已加入；真实 PostgreSQL 事务、并发、回滚、库存对账及四条管理端 HTTP 操作链路均已通过 |
| Stage 3 订单、履约与外设 | 阶段验收完成 | 订单状态机、库存预约/释放、支付退款、回调 HMAC、打印 CRUD、销售履约菜单/权限/管理端页面和状态动作已加入；真实 PostgreSQL 服务集成和管理端 HTTP 完整链路均已通过 |
| Stage 4 商城与营销 | 本地阶段验收完成，真实商户联调待完成 | 商城/营销模型与 migration、Customer JWT、微信 code 登录、JSAPI 支付与 API v3 退款/回调、结算原子事务均已实现；双租户商城 E2E、23 个管理 HTTP 操作、8 类营销管理入口、37 个 Customer API 和 114 个管理业务 API 响应契约已通过，真实回调仍需商户凭据 |
| Stage 5 mobile | 仓库内验收完成，真实商户 E2E 待完成 | `mobile/` 已包含独立 uni-app 配置、后端生成的 OpenAPI Mall 契约类型、Customer token 刷新/401 处理、租户编码解析、完整商城页面链路、收藏/足迹/充值套餐和微信真实编译/upload dry-run；有效微信商户环境 E2E 尚未执行 |
| Stage 6 数据迁移与切换 | 本地 ETL/对象演练完成，正式 staging 待执行 | `migrate.mjs` 已完成 50 个业务实体 fixture dry-run/live、幂等重跑、checkpoint 和数量/金额/状态对账；本地 MinIO 14 对象 copy/resume/checksum 及目标库 14 个签名引用对 manifest `targetKey` 对账通过，真实备份/MinIO 和正式 staging 切换/回滚仍待完成 |

## 已验证证据

- Prisma schema 已格式化、校验并重新生成 Client。
- 空 PostgreSQL 数据库已成功执行全部 30 个 migration；共创建 86 张 public base table（含 `_prisma_migrations`，即 85 张应用表），包含 Stage 1–4 业务 migration 和 SaaS 套餐菜单上限 migration。
- 空库 seed 连续执行两次均成功，已验证幂等性；审计结果为 157 条 `SystemMenu`、1 个默认租户、free/pro 套餐各 157 条 `SaasPlanMenuGrant`（共 314 条），重复套餐授权为 0。
- 后端构建通过（2026-08-27；`corepack pnpm build`）。
- 管理端已加入销售履约、外设以及优惠券、兑换码、领券记录、余额调整、充值套餐/活动/订单和评价审核/回复的菜单、路由、表单和状态动作；管理端 `vue-tsc` 与生产构建通过。
- 真实 PostgreSQL 测试库已连续两次执行包含销售履约菜单的 seed；9 个带路径的销售履约菜单均已授予默认租户。
- Stage 2/3 领域单元测试和租户架构测试已通过。
- Stage 1 真实 PostgreSQL 商品主数据集成测试通过（2 tests；`catalog-postgres.integration.spec.ts`），覆盖两个租户使用相同单位、分类、品牌、仓库、供应商、Customer、SPU/SKU 自然键，商品/SKU 更新，商城信息及公开商品/分类读取，并验证跨租户查询、修改、父分类和商品关系写入拒绝。
- Stage 0 真实 PostgreSQL 租户开通集成测试通过（1 test；`tenant-bootstrap-postgres.integration.spec.ts`），验证 `admin`/`user` 默认角色、管理员归属和密码哈希、套餐期限、默认及祖先菜单授权、禁用菜单排除、默认仓库、字典、小程序/微信支付配置占位项和租户绕过成功审计均在开通事务后正确落库。
- Stage 2 真实 PostgreSQL 采购库存集成测试通过（2 tests；`procurement-postgres.integration.spec.ts`），覆盖采购入库、采购退货、调拨、盘点四条链路，并验证并发单次生效、重复处理拒绝、库存不足整笔回滚、加权成本、单据状态、库存余额/流水对账及跨租户主数据关联拒绝。
- Stage 3 真实 PostgreSQL 履约集成测试通过（3 tests；`fulfillment-postgres.integration.spec.ts`），覆盖库存不足时整单回滚、下单锁库、余额支付及重放、并发发货单次扣库、确认收货、销售退货入库、退款重放、退款上限，以及订单/支付/打印配置跨租户拒绝；库存、流水、余额和订单状态对账一致。
- Stage 1–3 真实 PostgreSQL 管理端 HTTP 验收通过（2 tests；`management-http-postgres.integration.spec.ts`）：经 Nest Controller、ValidationPipe、DTO、租户上下文、领域服务和数据库完整回放主数据 CRUD、采购入库、采购退货、调拨、盘点、销售订单、现金收款、发货、收货、销售退货、退款和打印配置；验证伪造 `tenantId` 请求字段、跨租户关联、读取、修改和单据操作被拒绝，最终库存余额/流水/锁定量和订单金额/状态对账一致。
- Stage 4 租户 schema 测试通过（16 tests；`marketing-tenant-schema.spec.ts`）。
- Stage 4 商城/微信服务覆盖服务端 code 换取、JSAPI 下单签名、API v3 支付与退款回调验签/AES-GCM 解密、支付订单号/金额/付款人校验、退款商户单号/金额校验和失败重提入口。
- Stage 4 业务覆盖结算原子性、优惠券并发领取/核销/退回、余额消费/退款/充值幂等和评价统计。
- Stage 4 真实 PostgreSQL 双租户商城 E2E 已扩展到商品、购物车、优惠券、余额、订单和评价，验证跨租户商品加入购物车、领券、余额调整、订单/评价读取与创建均被拒绝；结算同时验证优惠券关联、库存预约和购物车清除的原子事务。
- Stage 4 管理 HTTP 契约测试覆盖兑换码批量创建及类型转换、伪造 `tenantId` 剥离、可信内部租户上下文、兑换码/领券/充值订单查询、余额调整和 PATCH 评价回复；空回复由 ValidationPipe 返回 400。
- 商城营销管理页已固定 8 类路由、seed 菜单和页面配置；领券记录/充值订单保持只读，兑换码只支持创建，余额调整使用独立端点和 `balance:update`，评价回复使用 PATCH 和 `review:reply`。跨文件静态门禁 5 tests 已加入 CI。
- 营销时间 DTO 已改为 ISO 8601 字符串契约，无效日期会在请求验证阶段拒绝。
- 后端连接真实 PostgreSQL 的全量 Jest 通过（107 suites、671 tests passed，8 skipped；2026-08-27，`corepack pnpm exec jest --runInBand`）。8 个 skipped 均为需要部署后故障注入/归档往返入口的 staging runtime adapter 场景。
- 真实 PostgreSQL 租户隔离、商城并发与 Customer 双租户流程测试通过（3 suites、8 tests），覆盖最后一张优惠券竞争、充值回调并发重放、同 openid 租户内独立绑定，以及 Customer JWT、地址、商品、购物车、优惠券、余额、订单和评价跨租户拒绝。
- 后端可在 preview mode 下不启动 Redis/Prisma 生成 Mall OpenAPI；37 个 Customer API operation 均声明 `application/json` 成功响应 schema，契约测试固定支付、优惠券、余额、评价和充值关键字段；mobile 使用 `openapi-typescript` 生成请求/响应类型且运行时客户端定义一致。
- 管理端 Catalog、Inventory、Fulfillment、MallAdmin 的生成式 OpenAPI 已固定 114 个业务操作，114/114 均声明 `application/json` 成功响应 schema；契约测试直接断言商品、库存、采购、订单、支付、打印、兑换码、余额、充值订单和评价关键字段，CI 同时检查生成文件漂移。
- migration runner 默认 dry-run、目标只读保护、ID 映射和日志脱敏已通过 Node 测试；staging fixture 已完成 50 个业务实体 live 迁移、幂等重跑、手动回退 checkpoint 后的恢复重跑和数量/金额/状态对账。
- `scripts/migration/migrate-objects.mjs` 已加入对象键提取、租户前缀 manifest、dry-run、内容 SHA-256 校验、跳过已存在对象和可恢复清单；补齐 `ProductSku` 与非 `id` 主键表扫描后，本地 MinIO 实测 14 个对象首次复制、第二次 14 个 checksum skip、FAILED=0。
- `scripts/migration/verify-object-references.mjs` 已在真实 PostgreSQL fixture 对账 14 个普通/数组/JSON/富文本签名文件 URL；全部 `filename` 等于 manifest `targetKey`，invalid=0、missing=0。
- 迁移合同、runner、对象迁移和引用对账门禁已通过（`corepack pnpm test:migration`：14 tests）；无数据库 dry-run 会生成计划报告且不写入目标库。
- `docs/migration/acceptance-runbook.md` 已固定备份、ETL、对账、双租户验收、切换和回滚证据要求。
- `docs/migration/completion-matrix.md` 已把 Stage 0–6、横切门禁和整体完成定义逐项映射为 PASS 或外部 BLOCKED，作为后续更新与放行依据。
- mobile `vue-tsc --noEmit`、`uni build -p mp-weixin`真实编译、微信构建配置 dry-run 和上传 dry-run 已通过（2026-08-27）。
- mobile 已验证生成微信小程序页面产物包含首页、分类、搜索、详情、购物车、结算、订单、优惠券、余额/充值套餐、地址、评价、收藏和足迹页面。
- `/mall`、Catalog、Inventory、Fulfillment 和 MallAdmin 已加入对应 Swagger 文档扫描范围；CI 已加入 OpenAPI 漂移检查、mobile 生成类型检查、真实 mp-weixin 编译和上传 dry-run。
- 部署契约门禁已通过（`corepack pnpm test:deployment`：7 tests），覆盖不可变镜像标签、部署状态保护、健康检查后记录状态、前一版本恢复、手动发布入口、CI 数据库迁移/租户隔离步骤，以及 staging/production 缺少稳定 `FILE_PROXY_SIGNING_SECRET` 时在构建/迁移前失败。
- 公共文件代理已改为 HMAC 签名 URL，只允许 `tenants/{tenantId}/...` 和受控 `icons/...`；归档对象、路径遍历、错 key/错签名请求均被拒绝。迁移作业会使用目标部署同一稳定密钥重写图片、JSON、数组和富文本引用。
- SaaS 套餐已加入 `SaasPlanMenuGrant` 功能上限；套餐编辑器支持菜单树，租户开通只授予所选套餐菜单及祖先，真实 PostgreSQL bootstrap 已证明不会再默认获得全局全部功能。
- 可观测性静态门禁已通过（`corepack pnpm test:observability:static`：32 tests）；固定镜像运行时配置验证已通过 Prometheus、Loki、Tempo 2.8.1、Alloy 1.9.1 以及 basic/full Nginx 检查。Tempo 使用布尔校验参数 `-config.verify=true`，Alloy 配置已按固定版本格式化。
- 后端可观测性 E2E/集成门禁通过（3 suites、9 tests passed）；另有 8 个 staging runtime adapter 场景按设计跳过，需部署后的故障注入入口和归档往返入口才能启用。
- 最终本地回归再次通过 Prisma format/validate/generate、后端 build、管理端 `vue-tsc`/生产构建、mobile 37 项 API 契约/类型检查/真实 mp-weixin 编译/构建与上传 dry-run、前端静态测试 80 tests、部署 7 tests、迁移 14 tests、可观测性静态 32 tests 和既有隐私静态检查；隐私 runtime canary 因本轮未启动运行栈按设计跳过。mobile 编译使用 CI 同款 `CHOKIDAR_USEPOLLING=1` 规避宿主机 inotify watcher 上限。

## 剩余待完善内容

### 1. Stage 0：基线与行为清单

- 使用 staging 旧库回放关键链路，补充真实输入、输出、库存/金额变化证据。
- 已明确租户开通时的默认角色、菜单、仓库和商城配置，并完成真实 PostgreSQL 开通验证；超级管理员通过 `admin` 角色语义自动拥有租户功能上限内的全部权限，普通用户默认不授予业务权限。

### 2. Stage 1：商品与主数据验收记录

- 已完成商品、SKU、分类、品牌、单位、仓库、供应商、Customer 的真实 PostgreSQL 服务回归和 HTTP/管理端 CRUD 回放，并由可重复执行的集成测试留存证据。
- 已完成两个租户相同编码创建、查询、修改、父子/商品关联和 SKU 批量替换的真实数据库隔离验证。
- 已验证公开商城商品列表、商品详情和分类只读取当前租户；响应 schema 元数据和 HTTP 契约已与 Stage 4 一并补齐。

### 3. Stage 2：库存与采购验收记录

- 已在真实 PostgreSQL 对采购入库、采购退货、调拨、盘点执行事务提交、异常回滚、重复提交、并发测试和 HTTP/管理端四条操作链路回放。
- 已对测试 SKU/仓库核对库存余额、库存流水、加权成本和单据状态；脱敏生产数据的全量对账仍归入 Stage 6 演练。
- 已验证供应商跨租户关联拒绝、租户 B 无法读取租户 A 库存，SKU/仓库/单据明细另有组合外键、租户架构测试和最终 API 回归。

### 4. Stage 3：订单、履约与外设验收记录

- 已完成真实 PostgreSQL 服务层“下单 → 余额支付 → 发货 → 确认收货 → 销售退货/退款”集成链路，以及管理端 HTTP“下单 → 现金收款 → 发货 → 确认收货 → 销售退货/退款”完整回放和金额、余额、库存、锁定量及流水对账。
- 已在真实数据库验证重复支付、并发发货、重复收货/退货、重复退款、退款金额上限和库存回退；微信支付回调的真实商户平台场景仍归入 Stage 4/5 联调。
- 打印模板、打印机和打印配置的数据库租户隔离已验证；如接入真实打印设备，仍需补充设备联调验收。

### 5. Stage 4：商城与营销最终验收

- 已补齐全部 37 个 Customer API 的响应 schema 元数据，并为支付、优惠券、余额、评价和充值增加生成后契约断言；mobile 重新生成类型及 `vue-tsc` 已通过。
- 已补齐全部 23 个 MallAdmin 操作的响应 schema、HTTP 契约以及 8 类营销管理入口；管理业务 OpenAPI 当前为 114/114。
- 补齐回调异常的真实商户平台验收场景。
- 已完成两个租户的 Customer、商品、购物车、优惠券、余额、订单和评价真实 PostgreSQL 隔离 E2E；仍需在真实微信商户与 mobile 端执行最终用户链路。

### 6. Stage 5：mobile 最终验收

- 使用真实测试租户和微信 AppID 完成微信登录、下单、支付、支付回调、订单查询和退款链路。
- 验证租户 A 登录后无法读取租户 B 的商品、Customer、购物车、订单、优惠券和余额。
- CI 已配置真实微信编译；正式上传仍需受保护凭据和发布窗口。

### 7. Stage 6：数据迁移与切换

- 本地 fixture 已完成字段/状态映射、50 实体批量 ETL、幂等重跑、检查点恢复和异常清单演练；仍需对脱敏生产备份执行同一套流程。
- 本地 MinIO 已完成 14 个对象迁移、checksum 重跑和数据库签名引用/manifest `targetKey` 对账；仍需使用真实源/目标对象副本和凭据复验。
- fixture 已完成商品、库存、订单、支付、退款、Customer 余额和优惠券的迁移前后对账；仍需对脱敏生产备份出具正式报告。
- 使用脱敏生产备份完成 staging 演练、停机切换、回滚和审计报告。

### 8. 最终审计与发布

- 已执行本地 observability E2E/集成、全量测试、真实 PostgreSQL 双租户隔离、空库初始化和幂等 seed；仍需在 staging 启用 8 个 runtime adapter 场景，完成真实依赖故障注入与 MinIO 归档往返。
- 完成部署、监控、日志、备份恢复和回滚验证，并保留 staging 验收证据。
- 以上项目全部有直接证据后，才能将 Stage 0-6 和整体迁移标记为完成。

## 当前未决项

当前仓库内可独立闭环的实现和本地门禁已完成；以下输入或授权尚未提供，整体迁移因此不能标记完成：

- staging 旧库及脱敏生产备份，用于旧链路回放和正式 ETL 演练。
- 真实源/目标 MinIO 凭据及对象副本，用于对象迁移和文件数量/校验和对账。
- 有效微信 AppID/AppSecret、商户号、API v3 Key、证书和私钥，用于登录、支付、回调、退款真实 E2E。
- 受保护的小程序上传凭据和明确发布窗口。
- 部署后的 observability 故障注入/归档往返入口及运行令牌，用于 8 个 runtime adapter 场景。
- staging 停机切换窗口、回滚审批和验收签字；若发布范围包含实体打印，还需真实打印设备。

## 如何更新

每完成一个迁移计划中的可验证交付物，更新对应阶段状态和“已验证证据”；只有最终审计中的所有要求均有直接证据时，才将整体目标标记为完成。

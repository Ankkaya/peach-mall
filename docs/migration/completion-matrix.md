# 迁移要求—证据矩阵

本矩阵把 [MIGRATION_PLAN.md](../../MIGRATION_PLAN.md) 的阶段完成标准和整体完成定义映射到可重复验证的证据。状态口径：`PASS` 表示仓库内已有直接证据；`BLOCKED` 表示实现已具备但仍缺外部环境、凭据或审批；任何 `BLOCKED` 未关闭前不得把整体迁移标记为完成。

## Stage 0–3

| 要求 | 状态 | 直接证据 |
| --- | --- | --- |
| Stage 0：基线构建、测试和迁移可执行 | PASS | 全量回归命令见进度台账；CI 执行 Prisma migrate、后端测试、前后端与 mobile 构建 |
| Stage 0：旧模型、API、页面、菜单、字段和状态映射已固定 | PASS | [legacy-contract-inventory.md](./legacy-contract-inventory.md) 与 `scripts/migration/` 的 50 实体依赖映射 |
| Stage 0：租户开通默认角色、套餐菜单上限、仓库和商城配置 | PASS | `tenant-bootstrap-postgres.integration.spec.ts`；`SaasPlanMenuGrant` migration；seed 幂等验证 |
| Stage 0：在真实 staging 旧库回放旧链路 | BLOCKED | 需 staging 旧库或脱敏生产备份；验收步骤见 [acceptance-runbook.md](./acceptance-runbook.md) |
| Stage 1：商品与主数据 schema、服务、权限、页面和种子 | PASS | `domains/catalog/`、Catalog migration、管理端 `/catalog/*` 页面、SystemMenu seed |
| Stage 1：两个租户可使用相同自然键且不能跨租户读写/关联 | PASS | `catalog-postgres.integration.spec.ts`、`catalog-tenant-schema.spec.ts`、`management-http-postgres.integration.spec.ts` |
| Stage 2：库存不为负、事务、并发幂等、ledger 和加权成本 | PASS | `inventory-ledger.service.spec.ts`、`procurement.service.spec.ts`、`procurement-postgres.integration.spec.ts` |
| Stage 2：采购入库、退货、调拨、盘点四链路与跨租户关系 | PASS | `procurement-postgres.integration.spec.ts`、`inventory-tenant-schema.spec.ts`、管理端 HTTP PostgreSQL 验收 |
| Stage 3：订单状态机、锁库/释放、发货/收货、退货和退款上限/幂等 | PASS | `fulfillment.service.spec.ts`、`fulfillment-postgres.integration.spec.ts`、支付回调 verifier/controller tests |
| Stage 3：订单/支付随机外部编号和外设跨租户隔离 | PASS | `fulfillment-tenant-schema.spec.ts`、`tenant-relation-policy.spec.ts`、真实 PostgreSQL 履约验收 |
| Stage 3：下单至退款/退货的金额与库存对账 | PASS | `fulfillment-postgres.integration.spec.ts` 与 `management-http-postgres.integration.spec.ts` |

## Stage 4–6

| 要求 | 状态 | 直接证据 |
| --- | --- | --- |
| Stage 4：Customer 与后台 User 身份、Token 和租户边界分离 | PASS | `catalog-tenant-schema.spec.ts`、`customer-token.guard.ts`、`mall-tenant-e2e.integration.spec.ts` |
| Stage 4：地址、购物车、收藏、足迹、评价、优惠券和余额隔离 | PASS | `marketing-tenant-schema.spec.ts`、双租户 mall E2E 与并发 integration tests |
| Stage 4：结算、优惠券和余额事务/并发/幂等 | PASS | `fulfillment.service.spec.ts`、`mall-concurrency.integration.spec.ts`、双租户 mall E2E |
| Stage 4：微信 code 登录、JSAPI 支付、API v3 回调和退款实现 | PASS | `wechat-provider.service.spec.ts`、mall/refund callback controller tests |
| Stage 4：真实微信商户回调与最终用户链路 | BLOCKED | 需有效 AppID/AppSecret、商户号、API v3 Key、证书和私钥 |
| Stage 4：37 个 Customer API 响应契约 | PASS | `mall-response.schemas.ts`、`mall-openapi.spec.ts`、`mobile/src/api/openapi.mall.json` |
| Stage 4：营销管理 HTTP、菜单、页面和权限入口 | PASS | `mall-admin.controller.contract.spec.ts`、8 类 `/mall-admin/*` 路由与 seed、`mall-admin-contract.test.mjs` |
| Stage 5：独立 uni-app、完整页面、租户解析、刷新 Token 与统一 401 | PASS | `mobile/src/`、mobile API contract verifier、type-check 与 mp-weixin 编译 |
| Stage 5：OpenAPI 类型生成、CI 编译和上传 dry-run | PASS | `openapi:mall`、`mobile generate:api/verify:api/build:weixin:compile/upload:dry-run`、CI workflow |
| Stage 5：测试租户完成真实微信登录至支付回调并验证第二租户不可见 | BLOCKED | 双租户服务端 E2E 已 PASS；客户端真实 E2E 仍需微信/商户凭据与发布窗口 |
| Stage 6：默认 dry-run、目标只读、批事务、checkpoint、ID map、脱敏日志 | PASS | `migrate.mjs`、`migrate.test.mjs` 与 50 实体 live fixture/checkpoint 恢复演练 |
| Stage 6：数量、金额、库存、状态、优惠券和余额对账 | PASS | live fixture 报告所有实体 `countMatches=true`，金额/库存/状态 reconciliation 一致 |
| Stage 6：对象 manifest、租户前缀、checksum、断点重跑 | PASS | `migrate-objects.mjs`；本地 MinIO 14 copied、二次 14 checksum skipped、FAILED=0 |
| Stage 6：数据库对象引用与 manifest `targetKey` 对账 | PASS | `verify-object-references.mjs`；14 references、invalid=0、missing=0，含富文本与 SKU 图 |
| Stage 6：真实源/目标 MinIO 与脱敏生产备份完整 staging 演练 | BLOCKED | 需真实对象副本、两端凭据和脱敏生产备份 |
| Stage 6：停机切换、关键冒烟和回滚演练 | BLOCKED | 需 staging 切换窗口、回滚审批和验收签字 |

## 横切门禁

| 要求 | 状态 | 直接证据 |
| --- | --- | --- |
| 所有业务服务使用 `TenantPrismaService`，未知/缺失租户 fail closed | PASS | `tenant-prisma.architecture.spec.ts`、extension/service/integration tests |
| 父子和业务关系由组合外键与关系策略双重隔离 | PASS | catalog/inventory/fulfillment/marketing schema tests 与 `tenant-relation-policy.spec.ts` |
| Redis key、文件 key、配置和日志带租户边界 | PASS | `redis.service.spec.ts`、MinIO signed proxy tests、SystemSetting tenant key、tenant/platform log suites |
| 公共文件代理不能读取归档、遍历路径或其他租户对象 | PASS | `minio.controller.spec.ts`、`minio.service.spec.ts`；HMAC 签名只允许 `tenants/{id}/` 和受控 icons |
| 套餐菜单上限 → 租户授权 → 角色授权 | PASS | `SaasPlanMenuGrant`、SaaS plan tests、真实 PostgreSQL tenant bootstrap test |
| 管理端业务 API 有直接响应契约 | PASS | `openapi.management.json`、`management-openapi.spec.ts`：Catalog、Inventory、Fulfillment、MallAdmin 共 114/114 操作具有成功响应 schema |
| 安全、审计、可观测性、隐私与部署基础未被迁移覆盖 | PASS | observability/privacy/deployment test suites 与保留的 platform/tenant 服务边界 |
| 部署复用稳定文件代理密钥并在迁移前校验 | PASS | Compose 强制 `FILE_PROXY_SIGNING_SECRET`；部署脚本 `compose config` preflight；部署与迁移 runbook |
| 空数据库执行全部 migration 并连续 seed 两次 | PASS | 30 个 additive migration；157 个菜单、free/pro 各 157 个套餐授权、重复授权 0；审计结果记录于进度台账 |
| 实体打印设备联调（若纳入发布范围） | BLOCKED | 需实体打印机；不影响软件层打印配置隔离和 CRUD 验收 |

## 整体完成定义

| MIGRATION_PLAN.md 完成条件 | 状态 | 判定 |
| --- | --- | --- |
| 商城、采购、库存、销售、支付、退款和小程序核心功能迁入 | PASS | Stage 1–5 代码、HTTP/API、页面、构建和 PostgreSQL 验收均有证据 |
| 两租户数据、缓存、文件、配置和日志无法串用 | PASS（本地） | 数据/关系/Customer E2E、Redis、签名文件、配置和日志测试通过；staging 再验仍受外部环境阻塞 |
| SystemMenu、租户授权和角色授权完整控制 | PASS | seed、菜单门禁、套餐菜单上限和 tenant bootstrap PostgreSQL 验收 |
| 旧数据脚本可 dry-run、重跑、对账、审计 | PASS | 50 实体 ETL、checkpoint、ID map、report、manifest、reference reconciliation |
| 核心金额与库存对账一致 | PASS（fixture） | Stage 2/3 PostgreSQL 与 Stage 6 fixture 对账通过；生产备份对账尚属 staging 阻塞项 |
| 后端、管理端、mobile、隔离和部署测试全部通过 | PASS（本地） | 最终命令与统计以 [MIGRATION_PROGRESS.md](../../MIGRATION_PROGRESS.md) 最新记录为准 |
| staging 完整迁移、业务验收和回滚演练 | BLOCKED | 缺 staging 数据/对象、微信凭据、切换窗口和审批 |
| `main` 可从空数据库初始化并通过部署流程发布 | PASS（仓库门禁） | 30 migrations、seed 幂等、不可变部署与健康失败自动回滚；真实发布需外部审批 |

因此当前结论是：仓库内可独立完成的迁移交付可以收口，但整体发布验收仍为 `BLOCKED`，不能提前标记“迁移完成”。

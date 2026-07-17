# 后端参考分层依据

> 说明：本文是 [`backend-reference-layer-rationale.md`](./backend-reference-layer-rationale.md) 的完整简体中文对照版。英文文档是本仓库遵循文档语言规范的默认来源；如两者出现差异，应以英文版为准并同步修正本译文。

## 1. 执行决策

后端能力迁移采用以下三层参考体系：

1. **Layer 1 — `platform-template`：架构与规范权威。**
2. **Layer 2 — `Nest-Admin-Soybean`：NestJS/Prisma 实现参考。**
3. **Layer 3 — `RuoYi-Vue-Plus`：企业级能力与业务规则参考。**

所有生产决策都必须从 Layer 1 出发，并最终回到 Layer 1。Layer 2 和 Layer 3 是证据来源，不是待合并的上游代码库。Layer 2 回答“这个能力可以如何用 NestJS 和 Prisma 表达？”，Layer 3 回答“这个企业级能力应覆盖哪些行为、边界情况和管理流程？”。任何一个参考层都不能单独决定目标设计。

两个参考层都不可或缺。只参考 RuoYi，容易把 Java/Spring 机制翻译成不兼容的 TypeScript 架构；只参考 Nest-Admin-Soybean，则容易把某一种 NestJS 实现误认为完整、权威的企业行为定义。将两者置于 Layer 1 的优先级约束下共同使用，可以把业务意图与实现机制分离开来。

本文是 [RuoYi 后端能力迁移计划](./ruoyi-backend-capability-migration.md)中实施工作的治理依据。

## 2. 参考层级

| 层级 | 仓库 | 权威性 | 主要问题 | 可以决定 | 不得决定 |
| --- | --- | --- | --- | --- | --- |
| 1 | `platform-template` | 具有约束力 | 什么方案符合本产品、架构、安全模型和仓库规范？ | 领域归属、API 契约、数据模型、认证边界、依赖版本、验收测试 | 不会自动把任何决策权委托给参考仓库 |
| 2 | `Nest-Admin-Soybean` | 实现证据，仅供参考 | 类似能力曾如何使用 NestJS 和 Prisma 实现？ | 候选模式、NestJS 扩展点、TypeScript 边界、测试场景 | 产品需求、目标命名、依赖采用、安全正确性 |
| 3 | `RuoYi-Vue-Plus` | 能力证据，仅供参考 | 企业系统通常需要哪些能力、管理流程和业务规则？ | 能力清单、规则发现、边界问题提示、运维流程 | 目标框架、持久化方式、认证栈、包结构 |

该层级关系是单向的：

```text
RuoYi 的能力意图与业务规则
                  ↓
NestJS/Prisma 的实现选项
                  ↓
platform-template 的决策、适配、测试与归属
```

它不是一种“当上层缺少决策时就由下层接管”的回退链。目标侧缺少决策意味着需要开展设计工作，而不是获得了复制最近参考实现的许可。

## 3. 为什么 Layer 1 是权威层

`platform-template` 已经定义了所有参考方案必须满足的生产约束：

- 当前后端技术栈由 [`backend/package.json`](../backend/package.json) 确定，包括 NestJS 11、Prisma 7、PostgreSQL、Redis、MinIO、Swagger 和 Jest。
- 租户身份与平台身份分别使用独立认证模块，见 [`auth.module.ts`](../backend/src/domains/auth/auth.module.ts) 和 [`platform-auth.module.ts`](../backend/src/domains/platform-auth/platform-auth.module.ts)。
- 租户上下文和当前 Prisma 辅助方法的行为是本地契约，见 [`tenant.middleware.ts`](../backend/src/common/tenant/tenant.middleware.ts) 和 [`prisma.service.ts`](../backend/src/infrastructure/prisma/prisma.service.ts)。
- 用户、角色、菜单、按钮权限、SaaS 套餐、订阅、配额、字典、配置、日志、上传、Redis Token 和 MinIO 都是已经存在的能力，并由 [`app.module.ts`](../backend/src/app.module.ts) 组装。
- 租户创建已经具备本地事务化初始化流程，见 [`tenant-bootstrap.service.ts`](../backend/src/domains/saas/tenant-bootstrap.service.ts)。
- 本地模块生成器说明见 [`add-module.md`](./add-module.md)。

这些不是可以被功能更丰富的参考仓库替换的临时默认值，而是兼容性约束。与它们冲突的参考方案必须适配，否则就应拒绝。

确立 Layer 1 权威可以防止三类架构漂移：

1. 引入第二套认证栈或持久化栈；
2. 重复建设本地已经具备的能力；
3. 通过复制代码，间接改变 API、错误、事务或模块规范。

## 4. 为什么 Layer 2 对实现适配必不可少

Layer 2 用于缩小企业能力描述与目标原生实现之间的转换鸿沟。它的价值在于提高实现适配度、发现风险并提升估算可靠性，而不是授予复制代码的许可。

`Nest-Admin-Soybean` 之所以相关，是因为其服务端使用 NestJS、Prisma、面向 PostgreSQL 的配置、JWT/Passport、Redis、调度、队列、校验和测试，证据见其 [`apps/server/package.json`](../../Nest-Admin-Soybean/apps/server/package.json) 和 [`app.module.ts`](../../Nest-Admin-Soybean/apps/server/src/app.module.ts)。它的代码为能力在 NestJS 应用中的落点提供了具体示例：

- 在 [`prisma.service.ts`](../../Nest-Admin-Soybean/apps/server/src/infrastructure/prisma/prisma.service.ts) 中，通过 Prisma 客户端扩展组合软删除、租户行为和慢查询观测；
- 在 [`tenant.extension.ts`](../../Nest-Admin-Soybean/apps/server/src/tenant/extensions/tenant.extension.ts) 中拦截租户查询；
- 在 [`data-permission.decorator.ts`](../../Nest-Admin-Soybean/apps/server/src/core/decorators/data-permission.decorator.ts) 和 [`data-permission.interceptor.ts`](../../Nest-Admin-Soybean/apps/server/src/core/interceptors/data-permission.interceptor.ts) 中，通过元数据、装饰器、拦截器和 Prisma 查询构建器实现数据权限；
- 在 [`idempotent.interceptor.ts`](../../Nest-Admin-Soybean/apps/server/src/core/interceptors/idempotent.interceptor.ts) 和 [`lock.interceptor.ts`](../../Nest-Admin-Soybean/apps/server/src/core/interceptors/lock.interceptor.ts) 中实现基于 Redis 的幂等与带持有者令牌的分布式锁；
- 在 [`audit.decorator.ts`](../../Nest-Admin-Soybean/apps/server/src/core/decorators/audit.decorator.ts) 和 [`audit.interceptor.ts`](../../Nest-Admin-Soybean/apps/server/src/core/interceptors/audit.interceptor.ts) 中定义语义化审计元数据；
- 在 [`transactional.decorator.ts`](../../Nest-Admin-Soybean/apps/server/src/core/decorators/transactional.decorator.ts) 中通过事务宿主控制事务；
- 在 [`module`](../../Nest-Admin-Soybean/apps/server/src/module) 下提供部门、岗位、客户端、在线会话、公告、任务、OSS、邮件、短信和通知等运维与管理模块。

### Layer 2 提供什么

- NestJS 原生扩展点：守卫、装饰器、拦截器、模块、Provider 和请求上下文。
- Prisma 特有问题：查询扩展覆盖范围、唯一键操作、事务、嵌套写入、软删除和 Repository 边界。
- 可与 Layer 1 对照评估的 TypeScript API 形态和依赖注入边界。
- 难以从 Java 实现中直接推导出的具体故障模式和测试用例。
- 在不直接翻译代码的前提下，把 RuoYi 概念转换为目标原生设计语言的桥梁。

### 缺少 Layer 2 会怎样

| 反事实场景 | 可能的失败结果 |
| --- | --- |
| 直接翻译 RuoYi 租户拦截器 | MyBatis 概念被强行塞进 Service 或 Controller，造成分散的 Prisma 过滤和不完整的操作覆盖。 |
| 逐字翻译 Spring 注解 | 增加了装饰器，却没有理解 NestJS 拦截器/守卫注册、请求作用域或事务上下文。 |
| 复制 RuoYi 服务分层 | 目标工程累积机械式 Controller/Service/Mapper 三层结构，与现有 NestJS 模块不契合。 |
| 从 Java 持久化行为推测 Prisma | 遗漏唯一键操作、嵌套写入、关联连接、批量操作和 `$transaction` 路径。 |
| 只依据企业模块名称进行设计 | 在缺少类似 NestJS 模块组合示例的情况下臆造 API 和 Service 边界。 |

因此，Layer 2 可以降低实现风险和估算不确定性，但不能证明某个实现是安全或适合目标工程的。

## 5. 为什么 Layer 3 对能力完整性必不可少

Layer 3 防止迁移退化为狭窄的代码模式练习。经检查的 RuoYi-Vue-Plus 模块所包含的企业能力清单比当前目标工程更广，管理概念也更为明确。它的价值在于提供业务语义与完整性检查提示，而不是采用 Java 实现机制。

具有代表性的证据包括：

- [`ruoyi-common-tenant`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common/ruoyi-common-tenant) 中的租户感知持久化与缓存概念；
- [`ruoyi-common-mybatis`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common/ruoyi-common-mybatis) 中的数据权限注解、Advice、Handler 和 Interceptor 行为；
- [`ruoyi-common`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common) 下可复用的幂等、限流、Redis、日志、OSS、Excel、SSE、WebSocket、邮件、短信、第三方登录、敏感数据和任务模块；
- [`ruoyi-system`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-modules/ruoyi-system) 中的客户端、部门、岗位、公告、操作日志、登录日志、租户、租户套餐和 OSS 配置；
- [`ruoyi-modules`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-modules) 下的独立生成器、任务和工作流模块；
- 根目录 [`pom.xml`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/pom.xml) 中的应用模块组装和框架版本。

### Layer 3 提供什么

- 比经检查的目标工程和 Layer 2 仓库更宽的能力检查清单。
- 业务词汇和管理流程：数据范围、客户端应用、在线会话、公告、组织结构、导入导出、存储配置和任务运维。
- 规则发现提示：生命周期状态、层级约束、撤销行为、日志语义、重试、故障可见性和管理权限。
- 识别哪些关注点应沉淀为可复用基础设施，而不是在各业务模块中重复实现。
- 区分广泛复用的平台能力与应用特定功能的方法。

### 缺少 Layer 3 会怎样

| 反事实场景 | 可能的失败结果 |
| --- | --- |
| 只使用目标工程和 Layer 2 | 迁移范围会跟随 NestJS 仓库恰好存在的文件，而不是来自有意识的企业能力盘点。 |
| 依据单个示例实现数据权限 | 可能遗漏关键范围模式、组织关系、自定义范围、导出行为和管理规则。 |
| 把会话仅实现为删除 Token | 客户端策略、设备元数据、租户管理、强制下线、密码变更撤销和审计要求仍未定义。 |
| 把导入仅实现为文件解析 | 字典转换、行级错误、授权一致性、大文件行为和运维历史会被忽略。 |
| 把任务仅实现为定时函数 | 不会考虑启停、手动执行、锁、重试、超时、执行历史和操作员可见性。 |

因此，Layer 3 可以降低产品能力不完整和业务规则遗漏的风险，但不能决定目标工程应如何实现某项能力。

## 6. 为什么两个参考层都需要

两个参考层降低的是不同种类的风险：

| 决策维度 | Layer 2 的贡献 | Layer 3 的贡献 | Layer 1 的决策 |
| --- | --- | --- | --- |
| 能力范围 | 展示已实现的 NestJS 模块和端点 | 展示成熟的企业功能族和管理流程 | 选择满足产品需求的最小范围 |
| 框架集成 | 展示守卫、拦截器、装饰器、Provider 和 Prisma 扩展 | 说明原始的横切能力意图 | 选择本地模块和策略边界 |
| 持久化 | 暴露 Prisma 操作和事务问题 | 暴露租户/数据范围不变量和生命周期规则 | 定义 Prisma 7 与 PostgreSQL 行为 |
| 安全 | 提供可测试的 NestJS 机制和反例 | 提供企业授权与审计预期 | 定义 fail-closed 语义和威胁测试 |
| 运维 | 展示队列、指标、追踪、任务和会话模块 | 提供管理流程和失败场景 | 选择依赖与服务目标 |
| 前端/API 适配 | 共享面向 Soybean 的全栈背景 | 提供既有管理系统概念 | 保持本地 DTO、响应、权限和路由契约 |

只有 Layer 2 而没有 Layer 3，可能得到技术上符合框架习惯、行为上却不完整的功能；只有 Layer 3 而没有 Layer 2，可能得到范围全面的需求，却以生硬或不安全的方式完成框架翻译。Layer 1 负责把这两类证据转化为受控的目标变更。

## 7. 能力映射

| 能力 | Layer 1 基线/权威 | Layer 2 实现证据 | Layer 3 能力证据 | 建议用法 |
| --- | --- | --- | --- | --- |
| 租户隔离 | [`prisma.service.ts`](../backend/src/infrastructure/prisma/prisma.service.ts) 中的租户上下文与选择性使用的 Prisma 辅助方法 | [`tenant.extension.ts`](../../Nest-Admin-Soybean/apps/server/src/tenant/extensions/tenant.extension.ts) 中的 Prisma `$extends` 查询拦截 | [`ruoyi-common-tenant`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common/ruoyi-common-tenant) 中的租户行处理器与缓存前缀 | 设计 Layer 1 的 fail-closed Prisma 7 策略；结合两个参考层检查操作覆盖与不变量。 |
| 数据权限 | 已有 RBAC 守卫，但没有完整的记录级范围引擎 | [`data-permission.decorator.ts`](../../Nest-Admin-Soybean/apps/server/src/core/decorators/data-permission.decorator.ts) 中的装饰器、上下文、拦截器和 Prisma 构建器 | [`ruoyi-common-mybatis`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common/ruoyi-common-mybatis) 中的数据权限 Advice/Interceptor 与部门范围 | 从 Layer 3 采用范围词汇，从 Layer 2 采用 NestJS 边界；在本地重写为 fail-closed 策略。 |
| 幂等 | [`redis.service.ts`](../backend/src/infrastructure/redis/redis.service.ts) 中已具备 Redis 原语 | [`idempotent.decorator.ts`](../../Nest-Admin-Soybean/apps/server/src/core/decorators/idempotent.decorator.ts) 中的装饰器/拦截器示例 | 独立的 [`ruoyi-common-idempotent`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common/ruoyi-common-idempotent) 模块 | 扩展本地 Redis 基础设施，并把 Key 绑定到目标租户/操作者语义。 |
| 限流 | [`login-throttle.service.ts`](../backend/src/domains/auth/services/login-throttle.service.ts) 中已有租户登录限流，但没有通用端点策略 | [`app.module.ts`](../../Nest-Admin-Soybean/apps/server/src/app.module.ts) 中组装的全局及自定义限流守卫 | 声明式 [`ruoyi-common-ratelimiter`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common/ruoyi-common-ratelimiter) 模块 | 扩展 Layer 1 现有限流能力，明确端点维度和故障行为。 |
| 分布式锁 | 尚无共享锁抽象 | [`lock.interceptor.ts`](../../Nest-Admin-Soybean/apps/server/src/core/interceptors/lock.interceptor.ts) 中的持有者令牌和 Lua 释放示例 | RuoYi 示例/公共基础设施中的 Redis 锁使用场景 | 采用持有者安全算法，再增加目标 Key 命名空间、遥测和测试。 |
| 审计 | [`operation-log.interceptor.ts`](../backend/src/common/interceptors/operation-log.interceptor.ts) 中已有全局操作日志拦截器 | [`audit.decorator.ts`](../../Nest-Admin-Soybean/apps/server/src/core/decorators/audit.decorator.ts) 中的显式语义元数据和 CLS 上下文 | [`ruoyi-common-log`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common/ruoyi-common-log) 中的日志注解/切面及操作、登录日志模型 | 增强 Layer 1 现有管线；不得创建并行日志系统。 |
| 组织与岗位 | 尚未建模 | [`dept.service.ts`](../../Nest-Admin-Soybean/apps/server/src/module/system/dept/dept.service.ts) 和 [`post.service.ts`](../../Nest-Admin-Soybean/apps/server/src/module/system/post/post.service.ts) 中的部门、岗位服务 | [`ruoyi-system`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-modules/ruoyi-system) 中的部门、角色-部门、用户-岗位和岗位模型 | 用 Layer 3 规则定义通用组织模型，用 Layer 2 估算 NestJS/Prisma 实现。 |
| 客户端应用 | 必须保留平台/租户认证分离 | [`client.service.ts`](../../Nest-Admin-Soybean/apps/server/src/module/system/client/client.service.ts) 中的 CRUD、超时与授权类型字段 | [`ruoyi-system`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-modules/ruoyi-system) 中的 `SysClient` 管理 | 用于配置现有认证域，绝不能合并两类身份。 |
| 在线会话 | [`redis.service.ts`](../backend/src/infrastructure/redis/redis.service.ts) 存储租户 access/refresh Token 和平台 access Token | [`online.service.ts`](../../Nest-Admin-Soybean/apps/server/src/module/monitor/online/online.service.ts) 中的在线列表与 Token 删除 | RuoYi 系统监控中的在线用户与强制下线管理 | 增加目标专用的会话索引和授权；不得暴露原始 Token，也不得复制 Key 扫描。 |
| 公告/消息 | 尚不存在 | [`module/system`](../../Nest-Admin-Soybean/apps/server/src/module/system) 下的公告与通知模块 | RuoYi 系统/公共模块中的公告与 SSE/WebSocket 支持 | 提取目标与生命周期规则；先做持久化，仅在需要时增加 SSE。 |
| Excel 导入导出 | 种子数据已有导出权限，但后端尚无共享设施 | ExcelJS 及 [`post.service.ts`](../../Nest-Admin-Soybean/apps/server/src/module/system/post/post.service.ts) 等导出示例 | [`ruoyi-common-excel`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common/ruoyi-common-excel) 中的转换、校验和监听器支持 | 构建显式 Layer 1 Schema，保证授权一致并限制工作负载。 |
| 对象存储 | [`minio.service.ts`](../backend/src/infrastructure/minio/minio.service.ts) 已实现 MinIO 上传、下载、删除、列表和预签名操作 | [`module/resource`](../../Nest-Admin-Soybean/apps/server/src/module/resource) 下的 OSS 与 OSS 配置模块 | [`ruoyi-common-oss`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common/ruoyi-common-oss) 中的 Provider Factory/Client 与 OSS 配置 | 用本地 Provider 契约封装 MinIO；不得替换它。 |
| 任务 | 已初始化 NestJS 调度 | [`module/monitor/job`](../../Nest-Admin-Soybean/apps/server/src/module/monitor/job) 中的任务、任务日志、Bull 和调度模式 | [`ruoyi-job`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-modules/ruoyi-job) 中的任务模块与 SnailJob 集成 | 从有限的 Layer 1 任务管理功能起步；推迟专业调度编排。 |
| 生成器 | 现有 `generate:module` 是权威实现 | [`module/system/tool`](../../Nest-Admin-Soybean/apps/server/src/module/system/tool) 下的生成器元数据、预览、历史、数据源和模板模块 | [`ruoyi-generator`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-modules/ruoyi-generator) 中的 RuoYi 生成器模块 | 等规范稳定后增强现有命令；不得导入任一参考生成器。 |

## 8. 采用边界与禁止复制范围

### Layer 2：作为证据采用，而不是作为源代码采用

可以安全参考的 Layer 2 输入包括：

- 候选 NestJS 边界和注册点；
- Prisma 操作覆盖检查清单；
- DTO 和模块拆分思路；
- 事务、会话、缓存、审计和可观测性测试场景；
- 实现复杂度估算。

不得直接复制：

- 包版本或整套依赖；Layer 2 使用 NestJS 10 和 Prisma 5，而 Layer 1 当前使用 NestJS 11 和 Prisma 7；
- 未验证 Layer 1 启动行为之前的全局 Provider 顺序；
- 租户默认值、超级租户绕过行为、缓存 Key、密钥或环境假设；
- 响应封装、异常类型、数据库命名、枚举值、路由路径或中文消息；
- 与 Layer 1 代码重复的完整模块或 Repository 层；
- 全量 Redis Key 扫描等对规模敏感的操作；
- 租户或数据范围上下文缺失时 fail-open 的行为。

代码检查揭示了以下具体警示：

- Layer 2 的租户扩展在没有租户 ID 时可能返回不带过滤的查询，并可能在创建时分配超级租户 ID。Layer 1 要求租户访问 fail-closed，因此不得复制这些语义。
- Layer 2 的数据权限构建器在部门范围解析不到任何部门 ID 时可能返回空过滤条件。Layer 1 必须把空授权集解释为无权访问，而不是可访问全部数据。
- Layer 2 的在线会话服务会枚举 Redis Key，并映射存储的 Token 数据。Layer 1 应使用有界会话索引，而且不得暴露原始 Token。

这些警示正说明 Layer 2 是设计参考，而不是验收标准。

### Layer 3：采用行为，不采用框架机制

可以安全参考的 Layer 3 输入包括：

- 能力名称与相互关系；
- 业务状态、范围模式、生命周期规则和操作员流程；
- 值得集中实现的横切关注点；
- 负向场景与权限边界；
- 配置与管理要求。

不得直接复制：

- Sa-Token 认证或会话 API；
- MyBatis-Plus Mapper、查询包装器、拦截器或动态数据源代码；
- Spring 注解、切面、Starter、BOM、配置类或 Boot Admin；
- Java Controller/Service/Mapper 模板；
- 在没有 Layer 1 需求时引入 p6spy、SnailJob 服务端或工作流基础设施；
- Schema 命名、默认凭据、示例密钥、RSA/AES 材料或环境文件；
- 仅为了宣称功能对齐而扩展功能范围。

### Layer 1：先扩展，后新建

采用任何参考机制前，必须先在 Layer 1 搜索现有能力。默认做法是增强当前 Service 或模块：

- 强化 `PrismaService` 与租户上下文，而不是增加第二个 Prisma Client；
- 扩展 `RedisService`，而不是增加无关的 Redis 包装器；
- 增强操作日志管线，而不是引入并行审计数据库；
- 封装 `MinioService`，而不是替换对象存储；
- 扩展 `generate:module`，而不是增加另一个生成器；
- 保留两个现有认证域。

## 9. 冲突解决优先级

当参考实现之间存在冲突时，按以下顺序处理：

1. **安全与法律义务。** fail-closed 隔离、最小权限、密钥处理、审计完整性和适用的合规要求，优先于便利性和兼容性。
2. **已批准的 Layer 1 架构决策与仓库规范。** 本地身份边界、技术栈、模块规范、API 契约和数据归属具有约束力。
3. **已观测的 Layer 1 运行行为与回归契约。** 不得意外改变现有受支持行为。
4. **迁移计划中的能力验收标准。** 测试和可度量结果优先于结构上与参考实现相似。
5. **Layer 2 实现证据。** 只有完成兼容性与安全验证后，才优先用于 NestJS/Prisma 机制。
6. **Layer 3 能力证据。** 优先用于业务意图、范围和边界情况；实现机制必须彻底适配。
7. **新的本地设计。** 当两个参考层都不满足更高优先级规则时，应设计并记录目标专用方案。

常见冲突的处理方式如下：

| 冲突 | 处理方式 |
| --- | --- |
| Layer 2 提供了便捷但 fail-open 的模式 | 拒绝使用，或重写到满足 Layer 1 安全门槛。 |
| Layer 3 提供的数据范围模式多于产品需要 | 只实现已确认的模式，但保留可扩展的策略契约。 |
| Layer 2 与 Layer 3 使用不同字段名或状态 | 根据产品含义定义 Layer 1 术语，并在设计说明中显式映射。 |
| 参考实现与 Layer 1 模块重复 | 扩展 Layer 1，只引入缺失的行为或测试。 |
| 参考实现要求新增依赖 | 只有证明现有技术栈无法满足需求并记录运维成本后，才可批准。 |
| 前端预期与后端参考实现冲突 | 保持 Layer 1 API 契约，或显式进行版本化；不得因附带复制而更改契约。 |

每项冲突都必须记录所适用的优先级条目、选定结果、被拒绝的替代方案、证据链接、负责人，以及用于验证的测试或评审。缺少其中任一字段的冲突均视为尚未解决，并会阻止能力进入采用阶段。

## 10. 证据与验收门槛

任何能力都不能从发现参考实现直接进入开发阶段，必须先通过与各层相关的门槛。每个门槛都只有“通过”或“不通过”两种结果：决策记录必须链接每项必需材料，注明评审人和评审日期，并将每条通过标准标记为已满足。证据缺失或仍有未解决标准时，门槛即为不通过，不得作附条件通过处理。

### Layer 1 权威门槛

必需证据：

- 盘点现有本地代码、Schema、配置、测试和前端调用方；
- 说明本次工作是扩展、替换还是新建能力；
- 映射 Controller、Service/Policy、Prisma、Redis 或外部系统、API 响应与前端之间的数据流；
- 说明对平台身份与租户身份的兼容性影响；
- 明确安全、迁移、可观测性、回滚和归属决策。

通过标准：

- 基线盘点必须针对每个适用类别至少链接一项已检查材料：代码、Schema、配置、测试和前端调用方；
- 决策必须把能力标记为扩展、替换或新建，并注明其 Layer 1 负责人；
- 不引入并行的认证、持久化、缓存、审计、存储或生成器技术栈；
- 在实现前为验收测试用例分配标识符并写明预期结果；
- 每项偏离仓库规范的变更都必须链接已批准的架构决策，不得遗留未经批准的偏差。

### Layer 2 实现参考门槛

必需证据：

- 已检查的准确文件和代码路径；
- 相关依赖与框架版本差异；
- 已识别请求上下文、全局 Provider、事务、Redis 和 Prisma 操作方面的假设；
- 至少一个从实现中提取的负向或失败路径测试；
- 明确列出不会复制的代码和语义。

通过标准：

- 使用 Layer 1 的术语和模块边界重写建议设计；
- 版本对比必须记录 Layer 1 与 Layer 2 各自准确的 NestJS 和 Prisma 版本；
- 每个纳入评估的 Layer 2 模式都必须标记为采用、适配或拒绝，并说明理由；
- 任何保留的框架特定模式都必须在 NestJS 11 和 Prisma 7 上通过 Layer 1 兼容性验证或自动化测试；
- 对上下文缺失、并发、批量、关联、事务和故障行为逐项写明预期结果；不适用项必须注明理由；
- 不把复制的代码当作正确性证明。

### Layer 3 能力参考门槛

必需证据：

- 已检查的准确 RuoYi 模块、模型、注解、Service 或 Controller；
- 使用独立于 Java/Spring 术语的方式表述提取出的业务规则；
- 说明每条选中规则的产品相关性；
- 明确排除不受支持或不必要的功能范围；
- 建立源概念到 Layer 1 领域术语的映射。

通过标准：

- 不机械翻译 Java/Spring/MyBatis/Sa-Token 实现；
- 每条选中的业务规则都必须把准确的 Layer 3 源材料映射到 Layer 1 术语、目标用例和行为测试标识符；
- 每条经过检查但被排除的规则都必须记录排除理由；
- 排除源仓库的默认值和密钥；
- 所有验收标准都必须表述为可观测行为，而不是代码相似度。

### 联合采用门槛

只有当简要决策记录包含以下内容时，能力才可以进入实现：

1. Layer 1 基线与负责人；
2. Layer 2 实现发现和被拒绝的语义；
3. Layer 3 业务规则和被排除的范围；
4. 建议的 Layer 1 数据/API/模块设计；
5. 可度量的安全、功能和运维测试；
6. 迁移与回滚计划；
7. 依赖和维护成本。

对于租户隔离、数据权限、会话、加密和外部消息等高风险能力，门槛还必须包括对抗性测试和显式故障模式评审。

只有在决策记录的七项内容全部完整、所有适用的分层门槛均已通过、指定的 Layer 1 负责人批准记录，且没有尚未关闭的冲突或高风险评审时，联合采用门槛才算通过。

## 11. 建议工作流

每个能力工作包都应按以下顺序执行：

1. **从 Layer 1 开始。** 搜索本地模块、Schema、DTO、前端 API 用法、测试和规范，记录当前行为与差距。
2. **在 Layer 3 检查业务意图。** 提取能力范围、生命周期、操作员动作、权限、边界情况和失败预期，不复制框架术语。
3. **在 Layer 2 检查实现机制。** 识别可能的 NestJS/Prisma 边界、操作覆盖、依赖需求和具体失败场景。
4. **进行三方交叉分析。** 生成映射表：源概念、Layer 2 模式、Layer 1 基线、目标决策、拒绝原因和测试。
5. **编写 Layer 1 契约。** 定义持久化、API、授权、租户行为、错误、可观测性、前端影响、迁移和回滚。
6. **审查禁止复制清单。** 显式确认哪些源仓库和 Layer 2 细节不会进入目标工程。
7. **实现纵向切片。** 优先完成一条端到端路径，而不是铺开大量脚手架；包括数据库、Policy、API、测试和必要的前端契约变更。
8. **执行验收门槛。** 验证安全与失败路径后，再扩展到其他模块。
9. **更新本地规范。** 行为确定后，Layer 1 文档成为后续维护的权威来源；日常维护不再需要依赖参考仓库。

第一个迁移阶段应把此工作流应用于强制租户隔离。它可以清楚地验证分层体系：RuoYi 提供不变量，Nest-Admin-Soybean 提供 Prisma 扩展示例及其隐患，`platform-template` 则定义 fail-closed 行为、显式平台绕过、Prisma 7 兼容性和对抗性测试。

## 12. 风险与控制

| 风险 | 后果 | 控制措施 |
| --- | --- | --- |
| 参考层权威倒置 | Layer 1 被功能更丰富的仓库重塑 | 每个采用门槛都要求提供 Layer 1 基线和负责人 |
| 从 Layer 2 进行“照猫画虎”式复制 | 隐含假设、版本不兼容或 fail-open 行为进入生产 | 文件级检查、版本对比、拒绝语义清单、负向测试 |
| 从 Layer 3 机械翻译 | Java/Spring 抽象泄漏到 NestJS 模块和 Prisma 查询 | 先提取行为；禁止用框架翻译程度作为验收指标 |
| 功能对齐压力 | 不必要的工作流、消息、多数据源或调度器复杂度扩大范围 | 强制产品用例要求，并为 P2 能力编写架构决策 |
| 选择性取证 | 只复制参考实现的成功路径 | 要求反事实、故障路径、并发场景和对抗性测试 |
| 重复建设已有能力 | 两套缓存、审计管线、Token 存储或生成器发生分化 | “先扩展后新建”规则和仓库搜索证据 |
| 参考版本漂移 | 参考仓库未来变化悄然改变目标预期 | 每个工作包固定已检查的文件和日期；绝不自动同步 |
| API/前端不匹配 | 为贴近后端参考实现而破坏本地调用方 | 跨层契约映射和回归测试 |
| 复制敏感默认值 | 凭据或加密材料进入仓库 | 显式密钥排除和配置审查 |
| 文档停留在愿景层面 | 决策没有在实现中得到约束 | 把已接受决策转化为 Layer 1 规范、测试和代码审查规则 |

## 13. 结论

三层参考体系之所以必要，是因为迁移同时面对两个彼此独立的不确定性：企业能力是否完整，以及实现是否符合目标技术栈。`RuoYi-Vue-Plus` 更适合作为前者的来源，`Nest-Admin-Soybean` 更接近后者，但二者都不是 `platform-template` 的权威。

Layer 1 必须保持决策权，因为它承载真实的产品边界、当前代码、依赖版本、数据模型、认证分离和回归义务。Layer 2 应缩短从能力设想到 NestJS/Prisma 设计的路径，同时暴露实现隐患；Layer 3 应扩充业务规则和运维检查清单，同时保持与框架无关。

治理规则可以归结为一句话：从 Layer 3 发现行为，通过 Layer 2 评估实现机制，只接受经过本地测试与运维证据证明的 Layer 1 设计。

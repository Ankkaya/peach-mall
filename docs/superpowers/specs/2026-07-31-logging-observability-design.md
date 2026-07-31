# 全量日志与可观测性体系设计

日期：2026-07-31  
状态：已完成方案讨论，待书面规格复核  
适用范围：`frontend`、`backend`、Docker Compose 生产部署

## 1. 背景

项目已经具备租户操作日志、租户登录日志、平台操作日志和上传记录，但现有能力仍有以下问题：

- 操作审计通过未等待的异步数据库写入完成，进程退出或瞬时故障时可能丢失；
- 动作由 HTTP 方法推断，无法准确表达密码重置、角色分配、启停、导入和导出等业务语义；
- 没有统一的请求 ID、Trace、结构化运行日志、未知异常管理和前端错误采集；
- 平台登录日志、任务执行日志、告警记录、日志归档和恢复能力缺失；
- 生产部署没有集中日志、指标、链路追踪和告警设施；
- 敏感字段策略只应用于部分请求体，不能保证响应、异常和归档不泄露秘密。

本设计一次性建设完整能力，但实现过程按可独立验证的批次推进，最终统一交付。

## 2. 目标与非目标

### 2.1 目标

1. 建立可追责的租户、平台和系统审计账本。
2. 使用 `requestId` 和 `traceId` 串联浏览器、API、数据库、缓存、对象存储、日志和链路。
3. 在管理后台管理结构化业务日志，在 Grafana 管理高频运行数据。
4. 所有日志使用统一脱敏、限长、权限和留存策略。
5. 对普通审计提供可靠队列和降级，对关键安全操作提供事务型审计 outbox。
6. 通过代码预置 Grafana 数据源、仪表盘和告警，不依赖手工点击配置。
7. 支持日志归档、校验、删除和恢复演练。
8. 保持 Grafana 栈自托管，不依赖付费云服务。

### 2.2 非目标

- 不在管理后台重新实现 Loki、Tempo 或 Prometheus 的通用查询器；
- 不把所有原始请求和响应正文写入 PostgreSQL；
- 不开放任意代码形式的任务执行器；
- 不承诺多机高可用，本期目标是日请求量十万以内的单机 Docker Compose；
- 不使用 Grafana Enterprise 或 Grafana Cloud 专有能力。

## 3. 已确认的架构决策

- 采用业务审计与运行可观测性双通道架构。
- PostgreSQL 保存需要权限、处理状态和长期追责的管理型日志。
- Loki、Tempo 和 Prometheus 分别保存原始运行日志、链路和指标。
- Grafana Alloy 作为 OpenTelemetry Collector 发行版，同时接收 OTLP 和 Grafana Faro。
- Grafana Unified Alerting 通过通用 Webhook 通知后端，后端保存告警生命周期。
- 生产规模按日请求量十万以内设计。
- 管理后台和 Grafana 分别承担业务管理与运维排障职责，通过深链接互通。

## 4. 总体架构

```text
Vue + Grafana Faro
        │ 前端异常、性能、请求上下文
        ▼
NestJS ───────── requestId / traceId ─────────┐
  │                                           │
  ├─ 业务审计通道                             ├─ 可观测通道
  │  @Audit + 统一脱敏                        │  Pino + OpenTelemetry
  │  Redis 可靠队列 / 事务 outbox             │
  ▼                                           ▼
PostgreSQL                               Grafana Alloy
  │                                           │
  ├─ 操作、登录、平台审计                     ├─ Loki：运行日志
  ├─ 数据变更、任务记录                       ├─ Tempo：链路
  ├─ API/前端异常处理状态                     └─ Prometheus：指标
  └─ Grafana 告警记录                              │
  │                                                ▼
  └─ 180 天后归档 MinIO                         Grafana
                                                │
                              traceId 深链接 ◄───┘
```

Grafana Alloy 接收应用 OTLP 数据和 Faro 事件。应用运行日志同时输出 JSON 到 stdout，保证本地开发、容器原生日志和集中采集均可使用。基础设施日志如需通过 Docker API 采集，只授予 Alloy 只读访问并在部署文档中明确安全风险。

## 5. 请求上下文与关联标识

后端新增请求上下文中间件，使用 `AsyncLocalStorage` 保存以下字段：

- `requestId`：优先接收格式合法的 `X-Request-Id`，否则生成 UUID；
- `traceId`、`spanId`：由 OpenTelemetry 生成或从 W3C `traceparent` 继续传播；
- `actorDomain`：`TENANT`、`PLATFORM`、`SYSTEM` 或 `ANONYMOUS`；
- `tenantId`、`userId`、`username`；
- 应用名、环境、版本和实例 ID。

响应始终返回 `X-Request-Id`，并在安全允许时返回 `traceparent`。前端在错误提示、Faro 事件和错误摘要中携带这些标识。后端调用外部 HTTP 服务时继续传递 W3C Trace Context，但不得向不受信任目标发送内部用户或租户头。

## 6. 后端模块

新增统一 `ObservabilityModule`，内部保持以下清晰边界：

| 单元 | 职责 |
| --- | --- |
| `RequestContext` | 关联标识、操作者上下文和跨异步调用传播 |
| `StructuredLogger` | Pino JSON 输出、统一字段、日志级别和脱敏 |
| `AuditModule` | `@Audit` 元数据、语义动作、前后差异和可靠投递 |
| `AccessLogModule` | API 精简访问索引、慢请求和失败请求分类 |
| `ErrorLogModule` | 后端异常、前端异常聚合、认领和处理 |
| `JobLogModule` | 任务触发、重试、耗时、结果和异常 |
| `AlertModule` | Grafana Webhook 鉴权、去重、触发和恢复状态 |
| `RetentionModule` | 清理、MinIO 归档、校验、恢复和执行记录 |
| `TelemetryModule` | OpenTelemetry 日志、指标、链路与自定义业务指标 |

基础能力以公共服务和小型拦截器组合，不把所有逻辑继续堆入现有 `OperationLogInterceptor`。

## 7. 审计设计

### 7.1 自动基线与显式语义

所有写请求继续获得自动基线审计。高价值接口使用显式元数据：

```ts
@Audit({
  module: 'users',
  action: 'RESET_PASSWORD',
  targetType: 'user',
  targetId: 'params.id',
  captureDiff: false,
  critical: true,
})
```

`action` 保留粗粒度枚举用于统计，新增稳定的 `semanticAction` 字符串表达具体业务动作。显式元数据优先于 HTTP 方法推断；未标注写请求仍产生 CREATE、UPDATE、DELETE 或 OTHER 基线事件。

### 7.2 变更差异

- 只对允许的模型和字段捕获 before/after；
- 密码、Token、密钥和大字段从源头排除；
- 数据库存储字段级 diff，完整对象只在确有业务必要时保存；
- 单事件 JSON 默认上限 16 KiB，超过上限记录截断标志和原始大小；
- 批量操作记录目标数量和有界目标 ID 列表，不复制全部对象。

### 7.3 投递可靠性

- 普通事件优先进入启用 AOF 的 Redis 持久队列，由 worker 批量写入 PostgreSQL；
- Redis 不可用时直接写 PostgreSQL；PostgreSQL 不可用时事件留在 Redis 重试；
- 最终失败进入死信记录，增加指标并触发告警；
- 如果两个持久化入口同时不可用，普通操作不因日志故障回滚，但会产生最高级别运行错误；
- 权限分配、密码重置、平台跨租户访问等关键操作必须将业务变更和 audit outbox 写入同一 PostgreSQL 事务；outbox 无法写入时操作失败；
- outbox dispatcher 负责幂等投递，事件 ID 在数据库中具有唯一约束。

## 8. 数据模型

### 8.1 增强现有模型

`OperationLog` 增加：

- `eventId`、`requestId`、`traceId`；
- `semanticAction`、`success`、`source`；
- `beforeValue`、`afterValue`、`diff`、`truncated`；
- 受控的错误摘要，不默认保存成功响应正文。

`PlatformOperationLog` 补齐：

- IP、User-Agent、HTTP 方法、路径、状态码和耗时；
- `requestId`、`traceId`、目标类型、语义动作和 diff；
- 与租户操作日志一致的脱敏和大小限制。

`LoginLog` 覆盖登录、登出、注册、刷新、锁定、解锁和风险拒绝，并增加请求关联标识和安全事件原因。平台域新建 `PlatformLoginLog`，避免混入租户数据边界。

`UploadRecord` 增加 `requestId` 和 `traceId`，继续作为文件生命周期记录。

### 8.2 新模型

| 模型 | 关键字段与用途 |
| --- | --- |
| `ApiAccessLog` | request/trace、路由、方法、状态、耗时、操作者和 IP；不保存正文 |
| `ApiErrorLog` | 指纹、异常分类、堆栈、首次/最后出现、次数、处理状态和处理人 |
| `FrontendErrorLog` | 应用版本、页面、浏览器、指纹、摘要、次数和处理状态 |
| `JobExecutionLog` | 任务、触发方式、尝试次数、开始/结束、耗时、结果和错误 |
| `AlertEvent` | 告警指纹、规则、严重度、labels、触发/恢复/确认和通知结果 |
| `AuditOutbox` | 关键审计事件、投递状态、尝试次数和下次重试时间 |
| `LogDeadLetter` | 最终失败事件的受控摘要，不存未脱敏原文 |
| `LogArchiveManifest` | 日志类型、时间范围、对象键、数量、SHA-256、状态和版本 |
| `LogRetentionRun` | 每次归档/清理执行的进度、结果和错误 |

`ApiAccessLog` 使用时间范围复合索引并按月分区。Prisma migration 使用受控 SQL 创建和维护分区；查询始终要求租户或平台域边界、时间范围和分页上限。

## 9. API 访问与异常处理

API 访问索引保存结构化元数据，不保存完整 query、body 或 response。完整且已经脱敏的运行上下文进入 Loki。默认记录所有业务 API，健康检查、指标抓取和 Faro 接收端按规则排除。慢请求阈值可配置，默认 1000ms。

全局异常过滤器捕获所有 `unknown`：

1. 规范化 HTTP 状态和对外消息；
2. 生成异常指纹并更新 `ApiErrorLog` 聚合；
3. 将完整堆栈写入受权限保护的数据库字段和 Loki；
4. 返回统一响应和 `requestId`，不向客户端泄露堆栈；
5. 对高频重复异常采用聚合和采样，保留首次、最近和计数。

异常状态为 `OPEN`、`PROCESSING`、`RESOLVED`、`IGNORED`，状态变更需要处理人和备注，并产生操作审计。

## 10. 前端可观测性

前端接入 Grafana Faro，采集：

- Vue 组件异常和全局 `errorHandler`；
- `unhandledrejection`；
- 资源加载失败；
- 路由切换、API 请求耗时和状态；
- Web Vitals 与受控的会话上下文。

以下内容不得采集：输入框内容、密码、Token、Authorization、Cookie、完整请求体、完整响应体和 URL 中的敏感查询参数。

Faro 完整事件发送给 Alloy。前端另向后端发送经过节流、去重和脱敏的错误摘要，后端按指纹 upsert `FrontendErrorLog`。Source Map 不发布到 Web 根目录；构建时上传到 MinIO，按应用版本在服务端还原堆栈。Source Map 对象使用独立前缀和严格权限。

## 11. 任务、告警和外部依赖

所有受管理任务通过统一执行包装器产生 `JobExecutionLog`，记录计划触发、手动触发、重试、超时和结果。任务 handler 必须来自 allowlist，不能执行任意模块路径或用户脚本。

Grafana Webhook 使用专用共享密钥或 Basic Auth，并配合来源网络限制。后端按告警指纹实现幂等，处理 FIRING、重复通知、RESOLVED 和人工 ACK。第三方通知通过适配器接口扩展，首期只实现通用 Webhook，不绑定企业微信、钉钉或飞书。

外部 HTTP、Redis、PostgreSQL 和 MinIO 操作进入 Trace；日志只记录目标服务、操作类别、耗时和错误摘要，不记录数据库连接密码、Redis 值或对象签名 URL。

## 12. 管理后台

建立“日志与监控”菜单组：

1. 可观测性总览；
2. 操作审计；
3. 登录安全；
4. API 访问；
5. 异常中心，包含后端与前端异常；
6. 任务日志；
7. 告警记录；
8. 上传记录；
9. 归档管理。

平台控制台单独提供平台审计和平台登录安全，租户管理员不能查询平台日志。

统一交互要求：

- 默认最近 24 小时，单次查询跨度最多 31 天；
- 所有分页设置最大值，使用稳定排序；
- 支持用户、租户、模块、动作、状态、IP、路径、指纹、requestId 和 traceId；
- 详情抽屉提供复制关联 ID 和 Grafana Logs/Trace 深链接；
- 数据变更展示字段级 diff，不展示未脱敏整份 JSON；
- 大批量导出作为异步任务写入 MinIO，导出本身产生审计；
- 日志内容不可编辑，只允许修改异常处理状态、告警确认和处理备注。

## 13. 权限模型

替换单一 `system:log:view`，至少拆分：

- `system:observability:overview`；
- `system:audit:view`、`system:audit:export`；
- `system:login-log:view`、`system:login-log:export`；
- `system:access-log:view`；
- `system:error-log:view`、`system:error-log:process`；
- `system:job-log:view`；
- `system:alert:view`、`system:alert:ack`；
- `system:log-archive:view`、`system:log-archive:manage`。

平台权限使用独立的 `platform:log:*` 命名空间。迁移期间保留旧权限到新查看权限的兼容映射，seed 更新后再移除旧映射。

## 14. 统一脱敏与安全

中央字段分类器同时处理请求、响应、异常、审计 diff、队列、stdout、Loki 和归档。默认拒绝记录以下类型：

- password、token、secret、credential、apiKey、privateKey、certificate；
- Authorization、Cookie、Set-Cookie 和签名参数；
- 银行账户、身份证件及产品配置中标记的个人信息；
- 文件正文和二进制内容。

支持字段名、JSON Path、HTTP Header 和业务 DTO 显式标记。所有字符串清除控制字符并限长，序列化器安全处理循环引用、BigInt、Buffer 和异常对象。脱敏测试使用代表性秘密 canary，任何存储或日志输出出现 canary 都使测试失败。

`X-Forwarded-For` 只在请求来自受信任 Nginx 代理时使用。Grafana 禁止匿名访问，Loki、Tempo、Prometheus 和 Alloy 不公开端口。Faro 接收路径单独配置 CORS、限流、请求大小和允许的应用 ID。

## 15. 自托管 Grafana 栈

Docker Compose 增加：

- Grafana OSS；
- Grafana Loki；
- Grafana Tempo；
- Prometheus；
- Grafana Alloy；
- PostgreSQL 和 Redis exporter；
- 容器与主机指标采集组件。

MinIO 暴露其内建指标给 Prometheus。所有可观测服务使用内部网络和持久卷，配置健康检查、资源限制和日志轮转。Grafana 的数据源、Dashboard、Folder 和告警规则通过 provisioning 文件纳入版本控制。

应用日志通过 OTLP 批量导出到 Alloy并镜像 stdout。Trace 使用 OTLP，指标由 Alloy/Prometheus 抓取或转发。生产环境默认关闭高基数标签，禁止把原始 URL ID、用户 ID、requestId 或 traceId 作为 Prometheus label。

## 16. 指标与告警

至少提供以下指标：

- HTTP 请求数、状态、P50/P95/P99 和在途请求；
- 前后端异常数、指纹数和错误率；
- 审计队列长度、处理延迟、重试、死信和直接降级写入；
- 任务成功、失败、超时和执行时长；
- PostgreSQL、Redis、MinIO 连接、延迟和错误；
- Node 事件循环延迟、堆内存、GC、CPU 和进程重启；
- 主机 CPU、内存、磁盘和容器资源。

首批告警包括：

- 5 分钟窗口 5xx 比例超过 5%，且至少 20 个请求；
- P95 超过 2 秒并持续 10 分钟；
- 前端异常率或白屏事件突增；
- 登录失败、锁定或同 IP 攻击突增；
- 审计死信大于 0 或队列持续积压；
- 任务最终失败；
- PostgreSQL、Redis、MinIO 或可观测组件不可用；
- CPU、内存和磁盘达到 warning/critical 阈值。

## 17. 留存、归档与恢复

默认留存：

| 数据 | 在线留存 | 归档 |
| --- | --- | --- |
| 操作、登录、平台和数据变更审计 | PostgreSQL 180 天 | MinIO 1 年 |
| API 访问索引 | PostgreSQL 30 天 | 不归档 |
| API/前端异常、任务日志 | PostgreSQL 90 天 | 不归档 |
| Loki 运行日志 | 14 天 | 不归档 |
| Tempo Trace | 7 天 | 不归档 |
| Prometheus 指标 | 30 天 | 不归档 |

归档任务流程：

1. 取得带所有者令牌和 TTL 的 Redis 分布式锁；
2. 按租户、日志类型和时间窗口导出压缩 NDJSON；
3. 写入 MinIO 并创建 `LogArchiveManifest`；
4. 重新读取并校验记录数、SHA-256、版本和时间范围；
5. 校验成功后分批删除在线记录；
6. 失败时保留原数据并产生告警；
7. 恢复先进入临时表，验证租户边界和校验和后再执行受控导入。

审计日志不提供普通清空按钮。依法删除必须经过独立权限、原因、审批信息和新的审计事件。

## 18. 故障行为

| 故障 | 行为 |
| --- | --- |
| Redis 不可用 | 普通审计直接写 PostgreSQL；限流和队列指标告警 |
| PostgreSQL 不可用 | 普通事件保留 Redis 重试；业务按原有数据库依赖行为处理 |
| Redis 与 PostgreSQL 同时不可用 | 普通事件输出最高级别错误；关键安全操作拒绝执行 |
| Alloy/Loki/Tempo/Prometheus 不可用 | 核心业务和数据库审计继续；OTLP 使用有界缓冲，禁止无限占用内存 |
| MinIO 不可用 | 停止归档删除，保留在线日志并告警 |
| Grafana 不可用 | 采集和业务继续，恢复后可查询留存范围内数据 |

所有重试使用指数退避、随机抖动、最大次数和幂等键。任何缓冲队列必须有明确容量，满载时按日志等级采用策略并公开丢弃指标；关键审计不能进入可丢弃缓冲。

## 19. 测试策略

### 19.1 单元测试

- request/trace 上下文传播和非法头处理；
- 多层对象、数组、循环引用、异常、BigInt 和 Buffer 脱敏；
- 审计元数据解析、语义动作和字段级 diff；
- 异常指纹、重复聚合和状态流转；
- 归档分片、SHA-256 和 manifest 校验。

### 19.2 集成测试

- 租户和平台数据隔离；
- 队列、数据库降级、outbox、幂等和死信；
- 权限拆分和旧权限兼容；
- 分区创建、分页上限和留存清理；
- Webhook 鉴权、去重、触发和恢复。

### 19.3 E2E 与故障演练

- 浏览器异常到 Faro/Loki 和后台摘要；
- API 请求到 Trace、运行日志和 Grafana 深链接；
- 告警触发、重复、确认和恢复；
- 分别关闭 Redis、PostgreSQL、Alloy、Loki、Tempo、Prometheus 和 MinIO；
- 从 MinIO 恢复到临时表并核对记录数和校验和。

### 19.4 性能与安全

- 以日请求量十万以内建模，普通 API P95 额外开销目标小于 10ms；
- 高并发审计不在请求线程执行大对象序列化或数据库批量工作；
- canary 秘密不得出现在 PostgreSQL、stdout、Loki、Trace、队列和归档；
- Faro 入口验证跨域、限流、大小限制和恶意事件内容。

## 20. 实施批次

一次性目标拆为六个连续工作包，每个工作包测试通过后进入下一个：

1. 请求上下文、Pino、统一脱敏、全局异常和 OpenTelemetry 基础；
2. 审计模型增强、`@Audit`、可靠队列、关键操作 outbox；
3. 登录、平台、访问、异常、前端摘要、任务、告警和归档模型及 API；
4. 管理后台页面、权限、菜单、Grafana 深链接和异步导出；
5. Alloy、Loki、Tempo、Prometheus、Grafana、exporter、Dashboard 和告警；
6. 留存恢复、故障演练、负载测试、安全验证、部署和运维文档。

数据库 migration 必须支持从现有日志表平滑升级：新增字段先允许 null，部署新代码和回填后再收紧约束。每个工作包提供回滚说明，不删除现有日志数据。

## 21. 资源基线

建议生产主机至少 4 vCPU、8 GiB 内存和 80 GiB 可用磁盘。Compose 对每个可观测组件设置内存上限；日志量超过设计基线、磁盘增长超出预测或需要多实例高可用时，应独立评审存储和部署拓扑，不直接在本方案中堆叠集群复杂度。

## 22. 最终验收条件

1. 所有写操作都有基础审计，高风险操作具备明确语义和字段级 diff。
2. 租户、平台和系统事件在数据库、API、页面和导出中保持数据边界。
3. 任一前后端异常可以通过 requestId/traceId 定位到访问索引、日志和 Trace。
4. 密码、Token、Cookie、密钥和受管个人信息不出现在任何日志链路。
5. Redis 或 Grafana 栈单点故障不导致核心业务不可用；关键审计无法持久化时安全操作拒绝执行。
6. Grafana 数据源、Dashboard 和告警通过代码自动配置，并成功完成一次触发与恢复演练。
7. 留存任务成功完成归档、校验、删除和临时表恢复。
8. 容器重启后持久化数据和 Grafana 配置仍然存在。
9. 普通 API P95 额外开销小于 10ms，日志队列无持续积压。
10. 部署、容量、权限、故障处理、归档恢复和隐私策略文档齐全。

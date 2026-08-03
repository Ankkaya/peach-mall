# 分层可观测性精简设计

## 背景

项目当前默认启动前端、后端、PostgreSQL、Redis、MinIO，以及 Grafana、Loki、Tempo、Prometheus、Alloy 和四个 exporter，共 14 个容器。完整观测能力同时注册 API 访问日志、异常中心、前端错误、任务、告警、归档、恢复、导出和留存调度。该默认形态适合生产运维，但对 CRUD 模板过重。

本设计将运行形态拆成基础模式和完整模式。基础模式是默认值，只承担 CRUD 平台需要的审计、安全和结构化日志；完整模式显式启用现有观测能力。高级日志数据模型和历史迁移继续保留，不删除已有数据。

## 目标

- 默认 Compose 只启动 `frontend`、`backend`、`db`、`redis`、`minio` 五个服务。
- 默认保留租户和平台的操作审计、登录日志、请求关联 ID、敏感信息清洗、结构化 stdout 和统一异常响应。
- 默认不注册访问日志入库、异常中心、前端错误采集、指标端点、任务日志、告警、归档、恢复、导出、分区和留存调度。
- 使用可选 Compose 覆盖文件恢复现有 14 服务完整观测能力。
- 完整观测栈故障不得阻止业务 API 启动。
- 两种模式共享一套代码库，不复制业务实现。

## 非目标

- 不删除 Prisma 高级日志模型。
- 不删除或改写历史数据库迁移。
- 不清理已有日志数据。
- 不移除 Redis 审计队列和关键操作的可靠审计语义。
- 不将应用拆分成微服务。

## 模式与配置

后端使用：

```env
OBSERVABILITY_MODE=basic
```

允许值只有 `basic` 和 `full`；缺省值为 `basic`。非法值在应用启动时明确报错。

前端使用构建变量：

```env
VITE_OBSERVABILITY_MODE=basic
```

允许值同样为 `basic` 和 `full`，缺省为 `basic`。基础 Compose 显式配置 basic，完整观测覆盖文件将两端覆盖为 full，并开启 OTLP 和 Faro。

## 后端模块边界

### LoggingCoreModule

始终加载，负责：

- `RequestContextService` 和请求关联 ID 中间件。
- `SensitiveDataSanitizer`。
- `StructuredLoggerService`。
- 统一异常响应和 stdout 错误日志。

基础异常处理不依赖 `ApiErrorLogService` 或 Prometheus。客户端仍收到现有统一错误结构，5xx 不暴露内部信息，日志持有 request ID 供排查。

### AuditLogsModule

始终加载，负责：

- 租户 `OperationLog` 和 `LoginLog`。
- 平台 `PlatformOperationLog` 和 `PlatformLoginLog`。
- 写操作审计拦截器。
- Redis/BullMQ 审计投递、关键操作 outbox 和现有失败保护。
- 操作日志与登录日志的基础查询 API。

保留当前可靠审计路径是为了不降低关键账号、权限、租户和订阅操作的安全性。内部审计指标可以继续作为无外部依赖的计数器存在，但 basic 模式不暴露 Prometheus 端点，也不注册 HTTP 指标拦截器。

### FullObservabilityModule

仅 `OBSERVABILITY_MODE=full` 时加载，负责：

- API 访问日志拦截和 PostgreSQL 批量写入。
- 后端异常聚合、前端错误接收和状态管理。
- Prometheus 指标控制器与 HTTP 指标拦截器。
- Job、Alert 和 Grafana webhook。
- 日志归档、下载、恢复、异步导出。
- 分区维护、留存调度和相应的 Redis 锁。

完整模块复用 LoggingCoreModule 和 AuditLogsModule，不重复注册全局拦截器或过滤器。

## 控制器与 API

现有 `SystemLogsController` 按职责拆分：

- 基础审计控制器提供租户操作日志和登录日志列表、详情。
- 完整观测控制器提供访问、异常、任务、告警、归档、恢复和导出 API。

平台日志控制器采用相同边界：basic 仅开放平台操作和登录日志；full 追加异常、告警、归档、恢复和导出。

在 basic 模式中，高级 API 必须未注册并返回 404，而不是返回空数据或 403。这确保高级 provider、定时器和写入路径没有被实例化。

## 前端行为

basic 模式仅注册和展示：

- 租户操作审计。
- 租户登录安全日志。
- 平台操作审计。
- 平台登录安全日志。

full 模式追加现有总览、API 访问、异常、任务、告警、归档、导出和 Grafana 关联链接。

路由与导航使用同一模式解析函数，避免只隐藏菜单而仍可直接访问路由。API 类型和高级页面源码继续保留，以供 full 构建使用。Faro 只在 full 模式且 `VITE_FARO_ENABLED=true` 时初始化。

## Compose 与 Nginx

`docker-compose.yaml` 变为五服务基础编排：

```text
frontend
backend
db
redis
minio
```

新增 `docker-compose.observability.yaml`，包含：

```text
grafana
loki
tempo
prometheus
alloy
postgres-exporter
redis-exporter
node-exporter
cadvisor
```

该覆盖文件同时将 backend 和 frontend 切换为 full，启用 OTLP、Faro、Grafana 公共路径，并挂载完整观测配置。业务容器不以 Grafana 或 Alloy 健康检查作为启动前置条件；遥测失败继续 fail-open。

Nginx 启动脚本根据环境生成观测 location：

- basic 模式下 `/grafana`、`/grafana/`、`/collect/faro` 返回 404，配置中不出现必须解析的 Grafana 或 Alloy upstream。
- full 模式下生成现有 Grafana 和 Faro 反向代理、安全来源校验、限流和隐私日志规则。

生产和 staging 覆盖文件不再隐式强制完整观测。部署方必须显式叠加 `docker-compose.observability.yaml` 才启用 full。

## 数据流

basic 写操作：

```text
HTTP request
  -> request context and tenant context
  -> business controller/service
  -> operation audit interceptor
  -> Redis audit queue or PostgreSQL fallback
  -> OperationLog / PlatformOperationLog
```

basic 普通请求和异常：

```text
HTTP request
  -> structured stdout with request ID
  -> Docker json-file rotation

exception
  -> sanitized structured error on stdout
  -> unified HTTP error response
```

full 模式在上述路径之外追加访问/异常数据库写入、OTLP/Faro、Grafana webhook、归档和留存任务。

## 故障处理

- basic 模式完全不连接 Grafana、Loki、Tempo、Prometheus 或 Alloy。
- full 模式下 OTLP 初始化或投递失败不得使 API 启动或请求失败。
- Grafana/Faro 代理目标不可用时仅相关路径返回 502，不影响 SPA 和 `/api`。
- 审计 Redis 入队失败继续使用 PostgreSQL fallback；两者均失败时保持当前关键审计失败语义。
- basic 异常过滤器不得尝试写 `ApiErrorLog`，避免错误处理再次依赖数据库日志链路。

## 测试与验收

### 配置测试

- 后端模式解析缺省为 basic，接受 basic/full，拒绝其他值。
- 前端模式解析缺省为 basic，接受 basic/full。

### 后端测试

- basic 应用模块未注册访问日志、异常中心、Grafana webhook、归档下载和导出路由。
- basic 应用模块未实例化 `AccessLogInterceptor` 和 `LogRetentionScheduler`。
- basic 操作日志与登录日志查询继续可用。
- basic 异常响应格式和 stdout 记录保持正确。
- full 模式现有系统日志和平台日志 API 测试继续通过。

### 前端测试

- basic 路由和导航只包含操作、登录日志。
- full 路由和导航包含全部现有日志页面。
- basic 不初始化 Faro。
- basic 与 full 均通过类型检查和构建。

### 部署测试

- `docker compose config --services` 对基础文件只输出五个服务。
- 叠加观测覆盖文件后输出完整 14 个服务。
- basic Nginx 配置检查通过且不要求解析 `grafana`、`alloy`。
- full Nginx 配置包含 Grafana/Faro 代理和现有安全限制。
- 后端 Jest、前端 Node 测试及构建通过。

## 文档更新

README 默认快速开始只描述五服务核心版，并增加完整观测启动命令。现有 `docs/observability/` 运维文档明确要求叠加观测覆盖文件。模块数量和项目结构说明同步到当前代码。


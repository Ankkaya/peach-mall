# 实施 ADR 与设计对照

本文逐节对照设计 `docs/superpowers/specs/2026-07-31-logging-observability-design.md`。`已实现`仅表示代码/静态测试有证据；`未验证`表示需要部署机运行；`偏差`表示实现刻意收窄或依赖外部条件。

2026-08-03 分层决策：默认 `basic` 只加载五个核心容器和基础审计边界；`docker-compose.observability.yaml` 及环境观测覆盖显式恢复完整 14 服务。Nginx 在启动时生成 basic 404 或 full 动态 DNS 代理。该切换保留 Prisma schema、迁移和历史数据。

| 设计章节 | 状态与证据 |
|---|---|
| 设计 §1 | 已实现：目标范围由 Tasks 1–16 覆盖；运行验收见 acceptance |
| 设计 §2 | 已实现：单机 Compose 与非目标边界见 deployment |
| 设计 §3 | 已实现：租户/平台边界、OSS、自托管安全测试 |
| 设计 §4 | 已实现：Alloy/Loki/Tempo/Prometheus/Grafana 配置；重启未验证 |
| 设计 §5 | 已实现：requestId/traceparent 中间件与前端关联测试 |
| 设计 §6 | 已实现：common observability 与 system/platform logs 模块 |
| 设计 §7 | 已实现：semantic audit、diff、outbox、dead letter 单元测试 |
| 设计 §8 | 已实现：Prisma schema/migration 静态验证；真实 migration PENDING |
| 设计 §9 | 已实现：access/error/security API 与 fallback 测试 |
| 设计 §10 | 已实现：Faro、source-map hidden build；runtime privacy SKIPPED |
| 设计 §11 | 已实现：jobs/alerts、webhook 去重；FIRING/RESOLVED PENDING |
| 设计 §12 | 已实现：租户和平台八类页面、权限与下载边界 |
| 设计 §13 | 已实现：granular permission 与旧权限兼容窗口 |
| 设计 §14 | 已实现：统一 sanitizer、canary 静态扫描；生产数据扫描未验证 |
| 设计 §15 | 已实现：锁版本内部网络与 Nginx 路由；Docker provisioning SKIPPED |
| 设计 §16 | 已实现：低基数指标、六类 Dashboard、规则静态测试 |
| 设计 §17 | 已实现：retention/archive/stage/merge；MinIO roundtrip PENDING |
| 设计 §18 | 已实现：Redis/PG/MinIO/telemetry 故障策略与单元测试 |
| 设计 §19 | 已实现：单元、静态、前端构建；E2E/runtime 依赖环境 |
| 设计 §20 | 已实现：Task 1–16 focused commits 与计划文件 |
| 设计 §21 | 已实现：4 vCPU/8 GiB/80 GiB 基线与阈值 |
| 设计 §22 | 部分未验证：静态/单元/构建 PASS；真实 PG、Docker、告警、归档、隐私 runtime、k6 尚待部署机 |

## 关键偏差与决策

1. 当前工作区没有 Docker、PostgreSQL、MinIO 或 k6，因此没有伪造 migration、restart、provisioning、archive roundtrip、privacy runtime、FIRING/RESOLVED 或负载结果。
2. Grafana 仅在 full 模式通过 Nginx `/grafana/` 暴露；Alloy/Loki/Tempo/Prometheus/exporter 管理端口保持内部网络，符合安全边界但不能从本机直接 curl 验证。
3. 归档恢复采用 staging 后显式 merge，增加人工复核步骤；这是对不可逆删除风险的收窄，不改变 eventId 幂等契约。
4. source map 只上传到受限内部端点并从发布包删除；若部署组织没有该端点，应保持上传步骤 PENDING，不得把 map 放进公网镜像。

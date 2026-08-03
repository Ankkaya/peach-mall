# Dashboard、告警与值班

本手册只适用于已用 common + environment observability 覆盖文件启动的 full 模式；basic 不提供 Grafana、Prometheus、告警 webhook 或高级日志页面。

## 已 provision 的 Dashboard

Grafana `/grafana/` 中 provision 六类 Dashboard：请求/错误、审计可靠性、登录安全、队列与任务、租户/平台概览、基础设施容量。Loki、Tempo、Prometheus 均使用低基数查询；`requestId` 和 `traceId` 只作为 JSON 字段过滤或跳转，不作为指标标签。

## 告警责任与响应

| 告警 | 初始责任人 | 5 分钟动作 | 30 分钟升级 |
|---|---|---|---|
| audit queue lag / dead letter | 后端值班人 | 查 BullMQ、Redis、`audit_delivery_outcomes_total` | 应用负责人 |
| PostgreSQL unavailable/fallback | 数据库值班人 | 查连接、磁盘、outbox 堆积 | DBA/应用负责人 |
| Redis unavailable | 后端值班人 | 保护写入、确认 PG fallback | 平台负责人 |
| MinIO archive failure | 数据平台值班人 | 停止删除、校验对象凭据 | 存储负责人 |
| disk > 80% / telemetry down | 平台值班人 | 限速、清理可重建缓存 | 基础设施负责人 |

每条告警必须有 owner、runbook 链接、影响范围和 requestId/traceId 查询入口。告警确认不是删除告警：在页面记录操作者、原因、时间和后续动作，并保留 FIRING 与 RESOLVED 两个状态。

## 告警演练与确认

```bash
# 读取规则与联系人
node --test scripts/verify-grafana-assets.test.mjs
# 部署机执行，确认 Prometheus target 与规则
curl -fsS https://<服务器域名>/grafana/api/health
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml exec prometheus wget -qO- http://localhost:9090/api/v1/targets
```

演练应在 staging 触发受控队列延迟，观察 Grafana 进入 `FIRING`，处理后恢复为 `RESOLVED`；再用带鉴权的后端 webhook 验证去重。真实环境演练结果登记到[验收证据](./acceptance-evidence.md)。

# 故障矩阵与应急操作

所有动作先记录 incident ID，使用内部地址执行，外部用户只使用 `https://<服务器域名>/`。只读诊断优先，恢复后运行 correlation、privacy 和告警检查。

Grafana、Prometheus、归档和高级日志故障诊断以 full 模式为前提；下列 Compose 命令必须同时包含 common 与 production observability 覆盖文件。basic 模式只执行核心数据库、Redis、MinIO 和 stdout 诊断。

| 故障 | 诊断 | 安全动作 | 恢复条件 |
|---|---|---|---|
| queue backlog / dead letter | `internal/metrics`、BullMQ wait/failed | 扩消费者或限速；dead letter 按 eventId 批量重放 | lag 归零且无新死信 |
| Redis | `redis-cli PING`、连接错误率 | 保留 PG fallback；不删 durable 数据 | Redis ready、队列 drain |
| PostgreSQL | `pg_isready`、连接池、磁盘 | 只读/停止非关键写；允许 Redis retention | migration/连接恢复且 outbox 清空 |
| MinIO | `mc admin info` 或对象 HEAD | retention halt，保留在线日志 | manifest SHA-256 验证通过 |
| Grafana | `/api/health`、provision 日志 | 不重置卷；重启单服务 | datasources/dashboards/rules 可见 |
| disk pressure | `df -h`、卷大小、Loki/Prometheus 指标 | 先扩盘/迁移，再按策略缩短 retention | 使用率低于 70% |
| high cardinality | Prometheus label/query、Loki streams | 禁止新增 ID label，回滚配置 | series/streams 回到基线 |

```bash
set -e
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml ps
df -h
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml exec db pg_isready -U postgres
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml exec redis redis-cli -a "$REDIS_PASSWORD" PING
curl -fsS https://<服务器域名>/grafana/api/health
```

## credential rotation（凭据轮换）

生成新值 → 写入密钥管理器 → 先更新依赖服务 → 验证健康和 webhook → 再吊销旧值。JWT refresh、MinIO、Grafana admin、webhook、metrics token 和下载 HMAC 分批轮换；保留审计，避免同时失去恢复凭据。

## privacy incident（隐私事件）

立即暂停导出/归档删除，限制查询权限，轮换泄露凭据，执行[隐私策略](./privacy-policy.md)中的 canary 扫描和受限删除，通知责任人并记录证据。不得把真实值放入日志、issue 或命令历史。

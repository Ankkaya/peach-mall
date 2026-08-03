# 审计、队列与日常运维

可靠操作/登录审计在 basic 与 full 都存在；`/internal/metrics`、告警、异步导出和高级运维端点仅在用 common + environment observability 覆盖文件启动的 full 模式可用。

## 事件与可靠投递

普通审计经 Redis durable queue 投递，失败时写 PostgreSQL fallback；授权、密码和跨租户动作在同一 PostgreSQL 事务写 outbox。worker 通过 `eventId` 幂等，重试耗尽写 dead letter，管理员只能在明确权限下重放并产生新审计事件。

```bash
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml exec backend wget -qO- http://localhost:3001/internal/metrics | grep -E 'audit_delivery|queue'
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml exec redis redis-cli -a "$REDIS_PASSWORD" LLEN bull:audit:wait
```

队列 backlog：先确认消费者与 Redis，再观察 lag 是否下降；不要手工删除队列。dead letter：导出事件 ID、错误类别和重试次数，修复依赖后按批次重放，仍失败则保留并升级。绝不改写原事件 payload。

## PostgreSQL、Redis 与权限

每日检查 outbox/dead-letter、分区和 retention job。租户查询必须经过 `TenantPrismaService`，平台查询必须经过 `PlatformPrismaService`；禁止用 raw SQL 绕过边界。`system:log:view` 只兼容旧的只读页面，处理/确认/导出/恢复分别需要 granular permission；permission compatibility 窗口结束前验证管理员替代权限，再移除旧菜单授权并保留迁移审计。

## 告警确认与导出

告警确认必须填写原因、责任人和预计恢复时间，状态保留 FIRING/ACKNOWLEDGED/RESOLVED。导出任务进入 BullMQ，完成后只返回同源 HMAC 下载代理；前端使用 `resolveSafeLogDownloadUrl`，禁止 `window.open` 直接打开对象存储地址。

```bash
node --test frontend/src/utils/observability-links.test.mjs frontend/src/utils/system-log-ui-security.test.mjs
node --test scripts/verify-grafana-assets.test.mjs
```

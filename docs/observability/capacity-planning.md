# 容量、留存与扩展

本手册的 Prometheus、Loki、Tempo 和高级日志留存测量只适用于使用 common + environment observability 覆盖文件的 full 模式；basic 只需测量五个核心服务及 PostgreSQL 审计表。

## 假设与留存

基线为 4 vCPU/8 GiB/80 GiB、每日 100,000 请求。在线审计/安全日志保留 180 days，访问日志 30 days，异常/任务 90 days，MinIO 审计归档 one year，Loki 14 days，Tempo 7 days，Prometheus 30 days。留存是上限而非删除许可；归档必须先验证。

## 每日测量

```bash
df -h
docker system df
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml exec db \
  psql "$DATABASE_URL" -c "select pg_size_pretty(pg_database_size(current_database()));"
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml exec db \
  psql "$DATABASE_URL" -c "select relname, pg_size_pretty(pg_total_relation_size(relid)) from pg_catalog.pg_statio_user_tables order by pg_total_relation_size(relid) desc limit 20;"
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml exec prometheus \
  wget -qO- http://localhost:9090/api/v1/query --post-data='query=prometheus_tsdb_storage_blocks_bytes'
```

记录请求量、日志字节/请求、队列峰值、Prometheus series、Loki streams、MinIO 对象增长和卷剩余空间，按周与基线比较。

## 阈值与动作

70% 触发观察，80% 触发扩盘/迁移计划，90% 触发保护模式（暂停归档删除以外的非关键写入并升级）。队列 lag 超过 30 秒、死信大于 0、Prometheus series 日增超过 20% 或 Loki stream 突增均需告警。先减少高基数和短期 retention，再迁移存储。

当单机持续超过 80% 磁盘、内存、IOPS 或日请求 100,000，或需要超过 30 天 metrics 留存时，将 Loki/Tempo/Prometheus/MinIO 迁移到外置持久存储；应用只改 endpoint/凭据，保留 requestId/traceId 契约。

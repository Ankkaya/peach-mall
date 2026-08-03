# 日志归档与恢复

本手册只适用于已用 common + environment observability 覆盖文件启动的 `full` 模式；basic 不注册归档、恢复和导出 API，这些端点返回 404。

## 归档前验证

归档任务按租户/平台边界读取 PostgreSQL，写入 MinIO `log-archives/` allowlist 对象。记录 manifest、行数、字节数和 SHA-256；对象必须先 `VERIFIED`，之后才允许删除在线行。下载走同源 HMAC 代理，不暴露 MinIO 内网地址。

```bash
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml exec backend pnpm exec jest --runInBand src/domains/system-logs/log-archive.service.spec.ts src/infrastructure/minio/minio.service.spec.ts
```

若出现 verification failure（SHA-256/行数验证失败），立即停止删除，标记 `EXPIRY_FAILED`，保留在线数据，隔离对象并重新上传；不得手工覆盖 manifest。

## staging restore 与 merge

1. 具备 `system:log-archive:manage` 或 `platform:log-archive:manage` 的管理员下载 manifest 并校验 checksum。
2. 调用 `POST /api/system-logs/archives/:archiveId/restore/stage`（或平台同等 API），只写 staging 表，不改在线日志。
3. 在 staging 环境检查租户、eventId、敏感字段和计数；异常则清理 staging，不触碰源对象。
4. 经过双人复核后调用 `.../restore/merge`，事务按 eventId 幂等合并，记录 reason、操作者和 mergedCount。

```bash
curl -fsS -H "Authorization: Bearer $RESTORE_TOKEN" -X POST \
  "https://<服务器域名>/api/system-logs/archives/<archive-id>/restore/stage"
curl -fsS -H "Authorization: Bearer $RESTORE_TOKEN" -H 'content-type: application/json' -X POST \
  "https://<服务器域名>/api/system-logs/archives/<archive-id>/restore/merge" \
  --data '{"reason":"approved staging verification"}'
```

## MinIO 故障与恢复

MinIO 不可用时 retention halt：不删除 PostgreSQL 行，告警 owner 为数据平台值班人。恢复后先 `HEAD` 对象、重算 SHA-256、核对 manifest，再恢复任务。PostgreSQL 备份恢复完成后重跑 partition/retention 检查，不跳过 eventId 唯一性。

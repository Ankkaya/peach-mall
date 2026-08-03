# 最终验收证据（2026-07-31）

本节记录当前工作区可复现的事实，不把没有依赖的运行验收写成通过。

## 当前实际结果

| 类别 | 结果 | 证据 |
|---|---|---|
| 静态脚本与文档契约 | PASS | `node --test scripts/*.test.mjs` |
| 后端单元测试 | PASS（数据库集成按环境跳过） | `corepack pnpm@10.26.2 --dir backend exec jest --runInBand` |
| 后端构建 | PASS | `corepack pnpm@10.26.2 --dir backend build` |
| 前端类型检查/构建 | PASS | `corepack pnpm@10.26.2 --dir frontend exec vue-tsc --noEmit`; `... frontend build` |
| PostgreSQL migration | PENDING（当前环境无 PostgreSQL） | 部署机命令见下 |
| PostgreSQL seed | PENDING（当前环境无 PostgreSQL） | 部署机命令见下 |
| Docker restart/provisioning | SKIPPED（当前环境无 Docker） | 部署机命令见下 |
| 告警 FIRING + RESOLVED | PENDING（需运行时演练） | staging 演练见下 |
| archive roundtrip | PENDING（需 MinIO/PG） | staging restore 命令见下 |
| privacy runtime | SKIPPED（无运行依赖） | `node scripts/test-log-privacy.mjs` 为静态/构建扫描 |
| k6 load | SKIPPED（当前环境无 k6） | 部署机 k6 命令见下 |

## 部署机补验命令

```bash
set -euo pipefail
docker compose -f docker-compose.yaml -f docker-compose.production.yaml up -d db redis minio
docker compose -f docker-compose.yaml -f docker-compose.production.yaml run --rm backend pnpm prisma migrate deploy
docker compose -f docker-compose.yaml -f docker-compose.production.yaml run --rm backend pnpm prisma:seed
docker compose -f docker-compose.yaml -f docker-compose.production.yaml up -d --build --remove-orphans
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml up -d --build
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml restart grafana alloy loki tempo prometheus
node scripts/test-observability-stack.mjs
node scripts/test-log-privacy.mjs
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml exec backend pnpm test:observability:runtime
k6 run scripts/load/observability-smoke.js
```

告警补验必须明确看到同一规则先 `FIRING`、处理后 `RESOLVED`，并将截图/查询 JSON、archive manifest SHA-256、privacy canary 输出和 k6 summary 附在变更记录；未完成前保持 PENDING/SKIPPED。

当前告警 FIRING + RESOLVED 验收状态：PENDING。

## 验收映射

请求头关联、脱敏、租户/平台隔离、可靠投递、归档恢复、Grafana 深链接、Faro 限流和资源留存分别由 Task 1–15 的测试与[实现 ADR](./implementation-adr.md)映射；运行时缺口不得通过修改状态文字掩盖。

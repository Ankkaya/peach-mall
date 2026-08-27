# 可观测性生产部署

本文面向一台单机 Docker Compose 主机。`basic` 是默认模式，只运行 frontend、backend、db、redis、minio 五个服务。完整 14 服务 `full` 模式的基线是 4 vCPU、8 GiB RAM、80 GiB 可用磁盘；日请求量约 100,000，超过容量边界时按[容量规划](./capacity-planning.md)迁移存储。

```bash
# 本地默认 basic
docker compose up -d

# 本地显式 full
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml up -d --build
```

basic 保留操作/登录审计、可靠投递、请求 ID、脱敏和结构化 stdout。访问日志、错误中心、告警、归档等高级 API 以及 Nginx 的 Grafana/Faro 入口返回 404。切回 basic 只停止新增高级日志采集，不执行 Prisma migration 回退，不删除高级日志表或历史行。

## 外部入口与前置条件

DNS 将业务域名的 A/AAAA 记录指向服务器。TLS 证书在宿主机或受信任的反向代理终止，前端 Nginx 只发布 80/443 对应的业务入口。用户在公网使用的地址是：

- 管理后台：`https://<服务器域名>/`
- Grafana：`https://<服务器域名>/grafana/`

不要把 `db:5432`、`redis:6379`、`minio:9000`、`loki:3100`、`tempo:3200`、`prometheus:9090` 或容器名当作公网地址；这些只在 Docker 内部网络可用。Grafana OSS 栈软件许可免费，但服务器、磁盘、对象存储、流量、TLS 证书和运维有人力/费用成本。

## 强密钥与环境注入

在部署机的密钥管理器中生成并注入，不把值写入 Git：

```bash
umask 077
openssl rand -base64 36 # DB_PASSWORD、REDIS_PASSWORD、MINIO_ROOT_PASSWORD
openssl rand -base64 48 # FILE_PROXY_SIGNING_SECRET、JWT_SECRET、JWT_REFRESH_SECRET、LOG_EXPORT_DOWNLOAD_SECRET
openssl rand -hex 32    # INTERNAL_METRICS_TOKEN、GRAFANA_WEBHOOK_TOKEN
```

生产 core `.env` 至少包含 `DB_PASSWORD`、`DATABASE_URL`、`REDIS_PASSWORD`、`FILE_BASE_URL`、`FILE_PROXY_SIGNING_SECRET`、`JWT_SECRET`、`JWT_REFRESH_SECRET`、`TENANCY_MODE`、`DEFAULT_TENANT_ID`（single 模式）、`MINIO_ROOT_USER`、`MINIO_ROOT_PASSWORD`、`MINIO_ACCESS_KEY`、`MINIO_SECRET_KEY`、`MINIO_BUCKET_NAME` 和 `CORS_ORIGINS`。`FILE_PROXY_SIGNING_SECRET` 必须至少 32 个字符并在发布之间保持稳定；迁移作业必须使用同一值。轮换该密钥会让数据库中已有的签名文件 URL 失效，因此只能配合 URL 重签名迁移执行。

只有 full 覆盖文件要求 `GRAFANA_ADMIN_USER`、`GRAFANA_ADMIN_PASSWORD`、`GRAFANA_DOMAIN`、`PUBLIC_BASE_URL`、`FARO_ALLOWED_ORIGINS`、`INTERNAL_METRICS_TOKEN`、`GRAFANA_WEBHOOK_TOKEN`、`LOG_EXPORT_DOWNLOAD_SECRET`、`OTEL_ENABLED` 和 `OTEL_EXPORTER_OTLP_ENDPOINT`。`OBSERVABILITY_MODE` 与 `VITE_OBSERVABILITY_MODE` 只接受 `basic` 或 `full`；Compose 覆盖文件会设置正确值。每个敏感值都应为随机、互不相同的生产值。

## 首次部署顺序

默认生产 basic：

```bash
set -euo pipefail
docker compose -f docker-compose.yaml -f docker-compose.production.yaml config >/tmp/platform-compose.yaml
docker compose -f docker-compose.yaml -f docker-compose.production.yaml up -d db redis minio
docker compose -f docker-compose.yaml -f docker-compose.production.yaml ps
docker compose -f docker-compose.yaml -f docker-compose.production.yaml run --rm backend pnpm prisma migrate deploy
docker compose -f docker-compose.yaml -f docker-compose.production.yaml run --rm backend pnpm prisma:seed
docker compose -f docker-compose.yaml -f docker-compose.production.yaml up -d --build --remove-orphans
docker compose -f docker-compose.yaml -f docker-compose.production.yaml ps
curl -fsS https://<服务器域名>/health/ready
```

显式生产 full 使用四个文件，顺序不可交换：

```bash
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml up -d --build
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml ps
curl -fsS https://<服务器域名>/grafana/api/health
```

staging full 使用：

```bash
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.staging.yaml -f docker-compose.observability.staging.yaml up -d --build
```

staging/production 工作流只从 GitHub Environment 读取 SSH 连接信息；应用配置保存在部署机受限权限的 `.env`。发布脚本会在构建和数据库迁移前运行 `docker compose ... config`，缺少 `FILE_PROXY_SIGNING_SECRET` 等必填值时立即终止。

迁移顺序固定为：备份 PostgreSQL → 拉取并校验镜像 → 启动 db/redis/minio → `prisma migrate deploy` → `prisma:seed`（仅初始化/幂等种子）→ 启动全部服务 → 健康与权限冒烟。迁移是前向、追加式；不要在生产执行 `migrate dev`。

## 升级、source map 与 Grafana provisioning

先执行备份并保存 Compose 配置，再滚动更新镜像。前端 production build 必须生成 hidden source map；在受限 CI/BuildKit 构建阶段使用 `SOURCE_MAP_UPLOAD_ENABLED=true`、内部 MinIO endpoint/bucket 和 BuildKit secrets 上传 `.map`，由 `frontend/scripts/upload-source-maps.mjs` 完成 PUT→HEAD 校验后删除发布包中的 `.map`。确认上传成功后扫描 `sourceMappingURL`、`sourcesContent` 和私密字段；Nginx 镜像不应包含 map 文件。若部署组织没有受限 MinIO 上传链路，保持 source-map 步骤 PENDING，不把 `.map` 放进公网镜像。

Grafana 的 datasources、dashboards、alert rules、contact points 和 policies 从 `observability/grafana/provisioning/` 挂载，由 Compose 启动时加载。升级后检查：

```bash
node --test scripts/verify-observability-config.test.mjs scripts/verify-grafana-assets.test.mjs
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml exec grafana wget -qO- http://localhost:3000/api/health
```

旧权限兼容窗口：先保留 `system:log:view` 只读访问，逐步授予新的 `system:log-*:view/manage` 和 `platform:log-*:view/manage`，完成兼容权限迁移与移除前先确认审计记录；不要直接删除角色或菜单导致现有管理员失去回滚入口。

## 部署后检查与备份

```bash
docker compose -f docker-compose.yaml -f docker-compose.production.yaml exec -T db \
  pg_dump -U postgres -d platform_db --format=custom --file=/var/lib/postgresql/data/pre-observability.dump
node --test scripts/verify-observability-docs.test.mjs scripts/verify-observability-config.test.mjs scripts/verify-grafana-assets.test.mjs
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml exec backend wget -qO- http://localhost:3001/internal/metrics
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml exec prometheus wget -qO- http://localhost:9090/-/ready
```

备份目标包括 PostgreSQL custom dump、MinIO `log-archives/` 对象、Grafana provisioning 文件和 Prometheus/Loki/Tempo 命名卷；详见[归档恢复](./archive-restore-runbook.md)中的 PostgreSQL、MinIO 和 Grafana provisioning 备份。备份成功后再宣布升级完成。

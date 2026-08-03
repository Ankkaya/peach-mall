# 自托管可观测性栈

本目录预置可选的 Grafana OSS、Loki、Tempo、Prometheus 与 Alloy，适用于单机 Docker Compose、日请求量约十万以内的部署。全部组件均为自托管 OSS，不依赖 Grafana Cloud 或 Enterprise 付费能力。

默认 `basic` 模式只有五个核心服务，不加载本目录的九个可观测性服务：

```bash
docker compose up -d
```

本地显式启用 14 服务 `full` 模式：

```bash
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml up -d --build
```

basic 模式下高级日志 API、`/grafana` 和 `/collect/faro` 返回 404；请求 ID、结构化 stdout、操作审计和登录日志仍然可用。停止 full 采集不会删除 Prisma 高级日志表、历史行或观测命名卷。

## 安全边界

- Grafana、Loki、Tempo、Prometheus、Alloy 和 exporter 都不发布宿主机端口，并只加入 `observability-net` 内部网络。
- 浏览器只能通过前端 Nginx 的 `/grafana/` 访问 Grafana，通过精确的 `/collect/faro` 向 Alloy 上报；不存在 Alloy 通配代理。
- Grafana 关闭匿名访问和注册。生产环境必须提供独立管理员账号与强密码。
- Faro 接收端在容器启动时把 `FARO_ALLOWED_ORIGINS` 编译为 exact-match Nginx 白名单，并强制 32 KiB 请求体、`POST/OPTIONS` 方法和每 IP 限速；Alloy 自身的宽 CORS 仅用于通过内部 Nginx 转发，不能从宿主机直接访问。
- Nginx 访问日志只记录 `$uri`，不记录 `$request`、`$request_uri` 或查询参数，避免归档下载 HMAC 令牌泄漏。
- Alloy 通过只读 Docker socket 采集容器 stdout。只读挂载仍等价于较高主机可见性，应仅在受控主机运行 Alloy，并限制镜像升级与配置修改权限。
- MinIO 生产环境不发布 9000/9001；指标端点只在内部网络开放。基础 Compose 强制显式提供根凭据，不再使用 `minioadmin` 默认值。

## 数据流与留存

```text
Vue Faro -> Nginx /collect/faro -> Alloy -> Loki / Tempo
Nest OTLP ----------------------> Alloy -> Loki / Tempo / Prometheus remote-write
Container JSON stdout ----------> Alloy -> Loki
Backend / exporters / MinIO ----> Prometheus -> Grafana
Grafana alerts -----------------> Backend authenticated webhook
```

- Loki：14 天（`336h`）
- Tempo：7 天（`168h`）
- Prometheus：30 天，并设置 20 GB 容量上限
- Grafana、Loki、Tempo、Prometheus 和 Alloy 使用命名卷

`requestId` 和 `traceId` 保持日志字段，不成为 Loki stream label 或 Prometheus label。Loki 数据源可从 `traceId` 跳到 Tempo，Tempo 可回查 Loki 并使用 Prometheus service map。

## 部署前变量

至少生成并通过 `.env` 或部署密钥系统注入以下值，禁止提交真实值：

```bash
openssl rand -base64 36  # MINIO_ROOT_PASSWORD
openssl rand -base64 36  # GRAFANA_ADMIN_PASSWORD
openssl rand -hex 32     # INTERNAL_METRICS_TOKEN
openssl rand -hex 32     # GRAFANA_WEBHOOK_TOKEN
```

生产 full Compose 还要求 `MINIO_ROOT_USER`、`MINIO_ACCESS_KEY`、`MINIO_SECRET_KEY`、`GRAFANA_ADMIN_USER`、`GRAFANA_DOMAIN`、`PUBLIC_BASE_URL` 和 `FARO_ALLOWED_ORIGINS`。`PUBLIC_BASE_URL` 使用不带尾斜杠的外部地址，例如 `https://admin.example.com`；`FARO_ALLOWED_ORIGINS` 应是同一个浏览器 Origin。

## 验证

```bash
node --test scripts/verify-observability-config.test.mjs
scripts/verify-observability-config.sh
```

验证脚本先执行不依赖 Docker 的安全不变量测试。Docker 可用时再执行 Compose 合并、Prometheus、Loki、Tempo 与 Alloy 的镜像原生配置验证；CI 可传 `--require-runtime`，让缺少 Docker 或镜像验证失败成为硬错误。

运行后只应从外部看到前端端口：

```bash
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml ps
curl -fsS https://admin.example.com/grafana/api/health
```

Grafana 健康接口经代理可访问，但页面仍要求登录。Loki、Tempo、Prometheus、Alloy 和 MinIO 地址不应能从公网连接。

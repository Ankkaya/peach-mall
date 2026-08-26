# 非破坏发布与回滚

## 原则

回滚只替换 `backend` 和 `frontend` 应用镜像。PostgreSQL、Redis、MinIO、Grafana 数据卷、审计队列和归档对象始终保留；数据库迁移必须保持向后兼容，紧急回滚不得 drop 表或列。

项目处于开发测试阶段，生产工作流仅支持 GitHub Actions 手动触发。`deploy_ref` 默认是 `main`，不会因 `main` push 自动部署。

## 发布状态

发布脚本为前后端生成同一个不可变 tag：

```text
<git-short-sha>-<UTC timestamp>
```

服务器在仓库的忽略目录中保存：

```text
.deploy/current-release
.deploy/previous-release
```

只有新版本通过 `/health/ready` 后才更新状态文件。旧镜像不会在发布阶段删除。

## 自动回滚

`scripts/deploy-production.sh` 按以下顺序执行：

1. 校验并检出指定的远端分支。
2. 使用新 release tag 构建 backend/frontend。
3. 启动基础设施并执行 `prisma migrate deploy`。
4. 使用 `--no-build` 启动新应用镜像。
5. 轮询后端 `/health/ready`。
6. 健康检查失败时，验证上一 release 的两张镜像仍存在，然后只替换 backend/frontend。

自动回滚命令等价于：

```bash
IMAGE_TAG="$PREVIOUS_RELEASE" docker compose \
  -f docker-compose.yaml \
  -f docker-compose.production.yaml \
  up -d --no-build --no-deps backend frontend
```

没有上一 release，或上一 release 镜像已被人为清理时，脚本会停止并保留失败容器、镜像、数据库和卷，要求人工检查，不会执行破坏性清理。

## 人工回滚

默认恢复 `.deploy/previous-release`：

```bash
cd /path/to/platform-template
bash scripts/rollback-production.sh
```

也可以指定服务器上仍存在的 release tag：

```bash
bash scripts/rollback-production.sh 237a958-20260815093000
```

脚本会先用 `docker image inspect` 验证前后端镜像，再以 `--no-build --no-deps` 替换应用容器；只有健康检查成功才轮换 current/previous 状态。

## full 回退到 basic

从 full 回到默认 basic 时，使用当前 release tag 重新创建五服务核心版并清理可选容器，但不删除卷：

```bash
IMAGE_TAG="$(cat .deploy/current-release)" docker compose \
  -f docker-compose.yaml \
  -f docker-compose.production.yaml \
  up -d --no-build --remove-orphans
```

basic 的高级日志 API 与 Grafana/Faro 入口返回 404；Prisma 日志表和历史数据仍然保留。

## 能力回滚矩阵

| 范围 | 回滚边界 |
|---|---|
| 应用/API/UI | 切回上一不可变镜像 |
| 数据库迁移 | 保留 additive migration，仅追加兼容修复 |
| 审计队列/outbox | 保留队列和 dead letter，恢复后幂等处理 |
| 日志归档/导出 | 保留 manifest、下载令牌记录和 MinIO 对象 |
| 留存/恢复任务 | 可暂停调度，但不删除 stage 或源日志 |
| Faro/OTLP | 可关闭采集，不能影响业务 API |
| Grafana/Loki/Tempo | 可停止容器，但保留命名卷 |

原可观测性 Task 1–16 的兼容回滚边界继续适用：

| 任务 | 回滚边界 |
|---|---|
| Task 1 | 回退 logger/middleware，保留已写日志与 requestId 列 |
| Task 2 | 关闭 OTEL/remote-write，保留 `/internal/metrics` 与业务可用性 |
| Task 3 | 回退应用镜像；保留 additive migration，不逆向删除表/列 |
| Task 4 | 暂停 worker，保留 Redis、outbox、dead letter，恢复后幂等 drain |
| Task 5 | 仅回退 API 查询页，不撤销审计数据或权限审计 |
| Task 6 | 关闭任务/告警消费者，保留 job 状态和 webhook 审计 |
| Task 7 | 回退 archive scheduler，保留 manifest 与 MinIO 对象 |
| Task 8 | 回退 admin API/UI，保留 download HMAC 和导出记录 |
| Task 9 | 暂停 retention/restore，保留 stage 表、manifest 和源日志 |
| Task 10 | 关闭 Faro 或 source-map 上传，保留后端错误摘要 |
| Task 11 | 回退租户日志页面，保留后端权限和数据 |
| Task 12 | 回退平台页面，禁止退回 tenant API 边界 |
| Task 13 | 停止 Alloy/Grafana 服务，保留命名卷与 stdout |
| Task 14 | 回退 dashboards/rules provisioning，不删除 Grafana 卷 |
| Task 15 | 停止 k6/演练，仅保留测试数据和审计证据 |
| Task 16 | 回退文档/入口链接，保留全部运行数据、迁移和归档 |

## 回滚后检查

```bash
IMAGE_TAG="$(cat .deploy/current-release)" docker compose \
  -f docker-compose.yaml \
  -f docker-compose.production.yaml ps
curl -fsS http://localhost:3001/health/ready
```

随后核对租户隔离、平台/租户登录、关键权限和审计投递。失败 release 镜像应保留到故障证据收集完成。

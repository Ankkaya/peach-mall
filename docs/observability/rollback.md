# 非破坏回滚矩阵（Task 1–16）

回滚原则：先停止发布、保留数据和证据，再回退应用镜像；数据库迁移只允许兼容性修复。紧急窗口内不得 drop 新列/新表、不得删除归档对象、不得清空队列或卷。

从 full 回退到默认 basic 时，使用核心生产命令重新创建 frontend/backend，并停止九个可选服务。basic 的高级日志 API 与 Grafana/Faro 入口会返回 404；这不会删除任何 Prisma 日志表、历史数据或命名卷。

```bash
docker compose -f docker-compose.yaml -f docker-compose.production.yaml up -d --build --remove-orphans
```

| 任务 | 回滚边界 |
|---|---|
| Task 1 | 回退 logger/middleware，保留已写日志与 requestId 列 |
| Task 2 | 关闭 OTEL/remote-write，保留 `/internal/metrics` 与业务可用性 |
| Task 3 | 回退应用到旧镜像；保留 additive migration，不逆向删除表/列 |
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

```bash
# 只回退应用镜像，禁止使用删除卷的命令
docker compose -f docker-compose.yaml -f docker-compose.production.yaml up -d --no-deps backend frontend
docker compose -f docker-compose.yaml -f docker-compose.production.yaml ps
```

恢复后运行静态测试、健康检查和[验收证据](./acceptance-evidence.md)中的部署机补验；确认权限兼容与租户/平台隔离仍成立。

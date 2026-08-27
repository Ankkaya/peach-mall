# Stage 6 staging 演练

本 runbook 用脱敏备份验证 `docker-demo` → `peach-mall` 的迁移，不在源库做写操作。

## 迁移前

1. 建立源 PostgreSQL、目标 PostgreSQL 和 MinIO 的备份，并记录备份校验和。
2. 冻结源系统写入，或记录冻结时间和增量范围；确认目标租户已启用且存在迁移操作人。
3. 以部署密钥注入 `SOURCE_DATABASE_URL`、`TARGET_DATABASE_URL`、`TARGET_TENANT_ID`、`FILE_BASE_URL`、`FILE_PROXY_SIGNING_SECRET` 和 MinIO 凭据；凭据不能写入命令历史、报告或日志。文件代理签名密钥必须与目标后端使用的稳定密钥相同，否则迁移后写入数据库的 URL 无法访问。
4. 先执行数据与对象 dry-run，审阅异常清单、对象 manifest 和目标库写入审计：

```sh
DRY_RUN=true node scripts/migration/migrate.mjs
DRY_RUN=true node scripts/migration/migrate-objects.mjs
```

对象 copy 使用相同的 manifest 路径可断点续传；live 环境必须另外提供两端
MinIO endpoint、bucket 和凭据：

```sh
DRY_RUN=false TARGET_TENANT_ID=42 SOURCE_DATABASE_URL=... \
  SOURCE_MINIO_ENDPOINT=... TARGET_MINIO_ENDPOINT=... \
  node scripts/migration/migrate-objects.mjs
```

## 执行与门禁

1. 使用目标部署的 `FILE_BASE_URL` 和同一个 `FILE_PROXY_SIGNING_SECRET` 运行 `migrate.mjs` live，再运行 `migrate-objects.mjs` live；保留两次运行的 JSON 报告和 manifest。
2. 报告必须满足：所有实体 `countMatches=true`、金额/库存汇总 `matches=true`、状态分布一致、异常数为 0。
3. manifest 必须满足：`FAILED=0`，目标对象数量与成功/跳过项一致，抽样校验大小和 etag/checksum；数据库所有已迁移图片/文件 URL 解出的对象键必须等于 manifest 中对应的 `targetKey`。
   使用 `TARGET_DATABASE_URL=... TARGET_TENANT_ID=... MIGRATION_OBJECT_MANIFEST=... node scripts/migration/verify-object-references.mjs` 生成机器可验证的对账结果。
4. 使用同一参数再次运行，确认没有新增插入；模拟中断后从 checkpoint/manifest 恢复。
5. 执行双租户隔离、登录→下单→支付回调→退款和管理端关键链路的 staging E2E。

## 切换

1. 冻结源写入并记录最终备份、迁移 runId、报告校验和。
2. 执行最后一次 live 迁移和对账；不满足门禁则停止切换。
3. 切换网关/域名到新应用，观察错误率、队列积压、支付回调和库存告警。
4. 保留源应用、源数据库和源对象至少一个回滚窗口，禁止立即删除。

## 验收记录模板

```text
环境：
源备份校验和：
目标备份校验和：
数据 runId：
对象 manifest：
对账结果：
E2E 结果：
操作人/时间：
```

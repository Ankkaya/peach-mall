# 迁移验收与切换 Runbook

## 1. Staging 前置条件

1. 使用脱敏源库、目标空库和专用目标租户；确认 `TARGET_TENANT_ID` 不是脚本默认值。
2. 先执行 `corepack pnpm prisma migrate deploy` 和幂等 seed，两次结果都必须成功。
3. 备份 PostgreSQL、MinIO 对象清单和当前部署状态；记录备份校验和。
4. 配置 `SOURCE_DATABASE_URL`、`TARGET_DATABASE_URL`、`TARGET_TENANT_ID`、`FILE_BASE_URL` 和稳定的 `FILE_PROXY_SIGNING_SECRET`，默认保持 `DRY_RUN=true`。签名密钥必须与目标部署一致，避免迁移后的对象 URL 无法访问。

## 2. ETL 演练

```sh
TARGET_TENANT_ID=42 node scripts/migration/migrate.mjs
DRY_RUN=false TARGET_TENANT_ID=42 \
  SOURCE_DATABASE_URL=... TARGET_DATABASE_URL=... \
  FILE_BASE_URL=https://api.example.test FILE_PROXY_SIGNING_SECRET=... \
  node scripts/migration/migrate.mjs
```

对象存储单独执行，目标键自动带租户前缀；生产运行必须额外注入两端 MinIO
endpoint、bucket 和凭据：

```sh
DRY_RUN=true TARGET_TENANT_ID=42 SOURCE_DATABASE_URL=... \
  node scripts/migration/migrate-objects.mjs
DRY_RUN=false TARGET_TENANT_ID=42 SOURCE_DATABASE_URL=... \
  SOURCE_MINIO_ENDPOINT=... TARGET_MINIO_ENDPOINT=... \
  node scripts/migration/migrate-objects.mjs
```

数据 ETL 会把商品、分类、品牌、轮播、评价及富文本中的源对象引用改写为
`tenants/{TARGET_TENANT_ID}/...` 对象对应的签名代理 URL；对象 manifest 中的
`targetKey` 必须与 URL 的 `filename` 参数一致。

执行后检查报告中的每个实体 `sourceCount`、`mappedCount`、`distinctTargetCount` 和 `exceptions`。
重复执行应使用相同源/目标/租户，runner 会通过稳定 runId、映射表和 checkpoint
跳过已经完成的记录。中断后直接重跑即可从各实体的最后 source ID 继续。

## 3. 对账与双租户隔离

- 每个主数据实体核对数量和租户归属。
- 每个 SKU/仓库核对 `Inventory.quantity`、`locked`、`available` 以及流水 `before/after`。
- 核对采购、订单、发货、退货、支付、退款各状态数量和金额。
- 核对 Customer 余额与 BalanceLog 汇总、优惠券发行/领取/核销数量。
- 使用租户 A/B 分别登录，验证商品、Customer、购物车、订单、优惠券、余额和评价不可见。
- 回调不携带租户头，使用 callback token 仍只能恢复 token 所属租户。

## 4. 切换、回滚与证据

冻结旧库写入后再次执行正式 ETL，保存最终报告和异常清单。冒烟通过后切换到
新应用；保留回滚窗口，回滚只恢复旧应用和旧库，不向旧库反向写入新数据。

证据目录至少包含：迁移报告、源/目标备份校验和、对账结果、双租户测试日志、
构建产物摘要、部署健康检查、回滚演练结果和审批记录。没有这些证据时不能把
Stage 0–6 标为完成。

import { createRequire } from 'node:module'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { rewriteEntityObjectReferences } from './object-references.mjs'

const require = createRequire(import.meta.url)
const { Pool } = require('../../backend/node_modules/pg')

export const ENTITY_SPECS = [
  spec('Unit', { natural: ['code'] }),
  spec('Category', { natural: ['code'], deferredForeign: { parentId: 'Category' } }),
  spec('Brand', { natural: ['name'] }),
  spec('Warehouse', { natural: ['code'] }),
  spec('Supplier', { natural: ['code'] }),
  spec('Customer', { natural: ['code'], transform: enrichCustomer }),
  spec('CustomerAddress', { foreign: { customerId: 'Customer' } }),
  spec('Banner'),
  spec('MallHotSearchKeyword', { natural: ['keyword'] }),
  spec('Product', { natural: ['spuCode'], foreign: { categoryId: 'Category', brandId: 'Brand', unitId: 'Unit' } }),
  spec('ProductSku', { natural: ['skuCode'], foreign: { productId: 'Product' } }),
  spec('ProductMallInfo', { key: 'productId', natural: ['productId'], foreign: { productId: 'Product' } }),
  spec('ProductMallStat', { key: 'productId', natural: ['productId'], foreign: { productId: 'Product' } }),
  spec('ProductSkuMallInfo', { key: 'skuId', natural: ['skuId'], foreign: { skuId: 'ProductSku' } }),
  spec('Inventory', { natural: ['skuId', 'warehouseId'], foreign: { skuId: 'ProductSku', warehouseId: 'Warehouse' } }),
  spec('Purchase', { natural: ['orderNo'], foreign: { supplierId: 'Supplier', warehouseId: 'Warehouse' } }),
  spec('PurchaseItem', { foreign: { purchaseId: 'Purchase', skuId: 'ProductSku' } }),
  spec('PurchaseReceipt', { natural: ['receiptNo'], foreign: { purchaseId: 'Purchase', warehouseId: 'Warehouse' } }),
  spec('PurchaseReceiptItem', { foreign: { receiptId: 'PurchaseReceipt', skuId: 'ProductSku' } }),
  spec('PurchaseReturn', { natural: ['returnNo'], foreign: { receiptId: 'PurchaseReceipt', supplierId: 'Supplier', warehouseId: 'Warehouse' } }),
  spec('PurchaseReturnItem', { foreign: { returnId: 'PurchaseReturn', skuId: 'ProductSku' } }),
  spec('Transfer', { natural: ['transferNo'], foreign: { fromId: 'Warehouse', toId: 'Warehouse' } }),
  spec('TransferItem', { foreign: { transferId: 'Transfer', skuId: 'ProductSku' } }),
  spec('Adjustment', { natural: ['adjustNo'], foreign: { warehouseId: 'Warehouse' } }),
  spec('AdjustmentItem', { foreign: { adjustmentId: 'Adjustment', skuId: 'ProductSku' } }),
  spec('Order', { natural: ['orderNo'], foreign: { customerId: 'Customer', customerAddressId: ['CustomerAddress', 'addressId'] } }),
  spec('OrderItem', { foreign: { orderId: 'Order', skuId: 'ProductSku' }, transform: enrichOrderItem }),
  spec('Shipment', { natural: ['shipmentNo'], foreign: { orderId: 'Order', warehouseId: 'Warehouse' } }),
  spec('ShipmentItem', { foreign: { shipmentId: 'Shipment', skuId: 'ProductSku', warehouseId: 'Warehouse' }, transform: enrichShipmentItem }),
  spec('SaleReturn', { natural: ['returnNo'], foreign: { shipmentId: 'Shipment', customerId: 'Customer', warehouseId: 'Warehouse' }, transform: enrichSaleReturn }),
  spec('SaleReturnItem', { foreign: { returnId: 'SaleReturn', skuId: 'ProductSku' }, transform: enrichSaleReturnItem }),
  spec('Payment', { natural: ['outTradeNo'], foreign: { orderId: 'Order', purchaseId: 'Purchase' }, transform: enrichPayment }),
  spec('PaymentRefund', { natural: ['refundNo'], foreign: { paymentId: 'Payment', orderId: 'Order' }, transform: enrichPaymentRefund }),
  spec('PrintTemplate', { natural: ['name'] }),
  spec('Printer', { natural: ['device'] }),
  spec('PrinterConfig', { natural: ['name'], foreign: { templateId: 'PrintTemplate', printerId: 'Printer' } }),
  spec('Coupon', { natural: ['code'] }),
  spec('CouponExchangeCode', { natural: ['code'], foreign: { couponId: 'Coupon', customerId: 'Customer' } }),
  spec('CouponReceive', { foreign: { couponId: 'Coupon', customerId: 'Customer' }, transform: enrichCouponReceive }),
  spec('Favorite', { natural: ['customerId', 'productId'], sourceNatural: ['userId', 'productId'], foreign: { productId: 'Product' }, transform: enrichCustomerOwned }),
  spec('BrowseHistory', { natural: ['customerId', 'productId'], sourceNatural: ['userId', 'productId'], foreign: { productId: 'Product' }, transform: enrichCustomerOwned }),
  spec('Cart', { natural: ['customerId', 'skuId'], sourceNatural: ['userId', 'skuId'], foreign: { skuId: 'ProductSku' }, transform: enrichCustomerOwned }),
  spec('Review', { natural: ['reviewNo'], foreign: { orderId: 'Order', orderItemId: 'OrderItem', productId: 'Product', skuId: 'ProductSku' }, transform: enrichReview }),
  spec('ProductReviewStat', { natural: ['productId'], foreign: { productId: 'Product' } }),
  spec('InventoryLog', { foreign: { skuId: 'ProductSku', warehouseId: 'Warehouse' }, transform: enrichInventoryLog }),
  spec('BalanceAccount', { natural: ['customerId'], foreign: { customerId: 'Customer' } }),
  spec('BalanceLog', { foreign: { accountId: 'BalanceAccount', customerId: 'Customer' }, transform: enrichBalanceLog }),
  spec('MallRechargePackage', { transform: enrichRechargePackage }),
  spec('MallRechargeActivity'),
  spec('MallRechargePackageActivity', { natural: ['packageId', 'activityId'], foreign: { packageId: 'MallRechargePackage', activityId: 'MallRechargeActivity' } }),
  spec('BalanceRechargeOrder', { natural: ['rechargeNo'], foreign: { accountId: 'BalanceAccount', customerId: 'Customer', packageId: 'MallRechargePackage', activityId: 'MallRechargeActivity' }, transform: enrichRechargeOrder }),
]

function spec(entity, options = {}) { return { entity, key: 'id', natural: [], sourceNatural: options.natural || [], foreign: {}, deferredForeign: {}, ...options } }
function quoted(value) { if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) throw new Error(`unsafe SQL identifier: ${value}`); return `"${value}"` }
export function deterministicToken(tenantId, entity, sourceId) { return createHash('sha256').update(`${tenantId}:${entity}:${sourceId}`).digest('hex').slice(0, 48) }
export function safe(value) {
  if (value === null || value === undefined || typeof value === 'number' || typeof value === 'boolean') return value
  return String(value).replaceAll(/[\w.+-]+@[\w.-]+/g, '[redacted-email]').replaceAll(/(?:\+?\d[\d -]{7,}\d)/g, '[redacted-phone]').replaceAll(/(?:openid|token|secret|password)[=:][^\s,]+/gi, '$1=[redacted]')
}
function logger(runId, dryRun) { return (event, data = {}) => console.log(JSON.stringify({ runId, event, dryRun, ...Object.fromEntries(Object.entries(data).map(([key, value]) => [key, typeof value === 'string' ? safe(value) : value])) })) }

export function assertTargetReadOnlySql(sql) {
  const statements = String(sql).split(';').map(statement => statement.trim()).filter(Boolean)
  const statement = statements[0] || ''
  if (statements.length !== 1 || !/^(?:SELECT|WITH|SHOW|EXPLAIN)\b/i.test(statement) || /\b(?:INSERT|UPDATE|DELETE|MERGE|CREATE|ALTER|DROP|TRUNCATE|GRANT|REVOKE|VACUUM|CALL|DO)\b/i.test(statement) || /\bFOR\s+(?:UPDATE|NO\s+KEY\s+UPDATE|SHARE)\b/i.test(statement)) {
    throw new Error('DRY_RUN 禁止目标数据库 DDL/DML')
  }
}

export function readOnlyTarget(pool) {
  return {
    query(sql, params) {
      assertTargetReadOnlySql(sql)
      return pool.query(sql, params)
    },
  }
}

export function readConfig(env = process.env) {
  const dryRun = !['false', '0', 'no'].includes(String(env.DRY_RUN || 'true').toLowerCase())
  const config = {
    dryRun,
    sourceUrl: env.SOURCE_DATABASE_URL?.trim(),
    targetUrl: env.TARGET_DATABASE_URL?.trim(),
    targetTenantId: Number(env.TARGET_TENANT_ID),
    actorUserId: env.TARGET_ACTOR_USER_ID ? Number(env.TARGET_ACTOR_USER_ID) : undefined,
    batchSize: Math.min(Math.max(Number(env.MIGRATION_BATCH_SIZE || 500), 1), 5000),
    artifactDir: resolve(env.MIGRATION_ARTIFACT_DIR || join(process.cwd(), 'migration-artifacts')),
    sourceMinioBucket: env.SOURCE_MINIO_BUCKET?.trim() || 'docker-demo',
    fileBaseUrl: env.FILE_BASE_URL?.trim(),
    fileProxySigningSecret: env.FILE_PROXY_SIGNING_SECRET?.trim(),
  }
  if (!Number.isInteger(config.targetTenantId) || config.targetTenantId <= 0) throw new Error('TARGET_TENANT_ID 必须是正整数，禁止脚本硬编码租户')
  if (!config.sourceUrl || !config.targetUrl) {
    if (!dryRun) throw new Error('正式迁移必须配置 SOURCE_DATABASE_URL 和 TARGET_DATABASE_URL')
  }
  if (!dryRun && (!config.fileBaseUrl || !config.fileProxySigningSecret)) {
    throw new Error('正式迁移必须配置 FILE_BASE_URL 和 FILE_PROXY_SIGNING_SECRET 以重写对象引用')
  }
  return config
}

export async function runMigration(config = readConfig()) {
  const runId = `${new Date().toISOString().replaceAll(/[-:.TZ]/g, '')}-${randomUUID().slice(0, 12)}`
  const log = logger(runId, config.dryRun)
  await mkdir(config.artifactDir, { recursive: true })
  log('plan', { targetTenantId: config.targetTenantId, batchSize: config.batchSize, configuredSource: Boolean(config.sourceUrl), configuredTarget: Boolean(config.targetUrl) })
  if (!config.sourceUrl || !config.targetUrl) {
    const report = { runId, targetTenantId: config.targetTenantId, dryRun: true, planOnly: true, entities: ENTITY_SPECS.map(({ entity }) => entity) }
    await writeReport(config.artifactDir, runId, report)
    log('dry-run-without-database', { message: '未连接数据库；仅输出执行计划，不会修改任何状态' })
    return report
  }

  const source = new Pool({ connectionString: config.sourceUrl, max: 3 })
  const targetPool = new Pool({ connectionString: config.targetUrl, max: 3 })
  const target = config.dryRun ? readOnlyTarget(targetPool) : targetPool
  const report = { runId, targetTenantId: config.targetTenantId, dryRun: config.dryRun, startedAt: new Date().toISOString(), entities: {}, reconciliation: {}, exceptions: [] }
  try {
    await validateDatabases(source, target, config)
    const actorUserId = await resolveActorUser(target, config)
    if (!config.dryRun) {
      await ensureControlTables(target)
      await startRun(target, { runId, config })
    }
    const context = { source, target, config, runId, actorUserId, report, log }
    for (const entitySpec of ENTITY_SPECS) await migrateEntity(context, entitySpec)
    report.reconciliation = await reconcile(context)
    report.finishedAt = new Date().toISOString()
    if (!config.dryRun) await finishRun(target, context, 'SUCCEEDED')
    await writeReport(config.artifactDir, runId, report)
    log('completed', { artifact: join(config.artifactDir, `${runId}.json`), exceptions: report.exceptions.length })
    return report
  } catch (error) {
    report.finishedAt = new Date().toISOString()
    report.failure = safe(error instanceof Error ? error.message : String(error))
    if (!config.dryRun) await finishRun(target, { runId, config }, 'FAILED', report.failure).catch(() => undefined)
    await writeReport(config.artifactDir, runId, report)
    throw error
  } finally {
    await Promise.allSettled([source.end(), targetPool.end()])
  }
}

async function validateDatabases(source, target, config) {
  const [sourceMarker, tenant] = await Promise.all([
    source.query(`SELECT to_regclass('public."Customer"') AS table_name`),
    target.query('SELECT id, "isEnabled", "deletedAt" FROM "Tenant" WHERE id=$1', [config.targetTenantId]),
  ])
  if (!sourceMarker.rows[0]?.table_name) throw new Error('源数据库不包含 docker-demo Customer 表')
  if (!tenant.rows[0] || !tenant.rows[0].isEnabled || tenant.rows[0].deletedAt) throw new Error('目标租户不存在或已停用')
}

async function resolveActorUser(target, config) {
  const result = config.actorUserId
    ? await target.query('SELECT id FROM "User" WHERE id=$1 AND "tenantId"=$2 AND "deletedAt" IS NULL', [config.actorUserId, config.targetTenantId])
    : await target.query('SELECT u.id FROM "User" u LEFT JOIN "_UserRoles" ru ON ru."B"=u.id LEFT JOIN "Role" r ON r.id=ru."A" WHERE u."tenantId"=$1 AND u."deletedAt" IS NULL ORDER BY (r.code=\'admin\') DESC, u.id LIMIT 1', [config.targetTenantId])
  if (!result.rows[0] && !config.dryRun) throw new Error('目标租户缺少迁移操作人；请配置 TARGET_ACTOR_USER_ID')
  return result.rows[0]?.id ?? null
}

async function ensureControlTables(target) {
  await target.query(`
    CREATE TABLE IF NOT EXISTS peach_migration_run (
      "runId" text PRIMARY KEY, "targetTenantId" integer NOT NULL, status text NOT NULL,
      "startedAt" timestamptz NOT NULL DEFAULT now(), "finishedAt" timestamptz, error text
    );
    CREATE TABLE IF NOT EXISTS peach_migration_id_map (
      "targetTenantId" integer NOT NULL, entity text NOT NULL, "sourceId" bigint NOT NULL,
      "targetId" bigint NOT NULL, "lastRunId" text NOT NULL, "updatedAt" timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY ("targetTenantId", entity, "sourceId")
    );
    CREATE TABLE IF NOT EXISTS peach_migration_checkpoint (
      "targetTenantId" integer NOT NULL, entity text NOT NULL, "lastSourceId" bigint NOT NULL DEFAULT 0,
      "lastRunId" text NOT NULL, "updatedAt" timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY ("targetTenantId", entity)
    );
  `)
}

async function migrateEntity(ctx, entitySpec) {
  const { source, target, config, report, log } = ctx
  const entity = entitySpec.entity
  const [sourceColumns, targetColumns] = await Promise.all([columns(source, entity), columns(target, entity)])
  if (!sourceColumns.size || !targetColumns.size) throw new Error(`迁移表不存在: ${entity}`)
  await validateSourceNaturals(ctx, entitySpec)
  const count = Number((await source.query(`SELECT count(*)::bigint AS count FROM ${quoted(entity)}`)).rows[0].count)
  const state = report.entities[entity] = { sourceCount: count, processed: 0, inserted: 0, reused: 0, exceptions: 0 }
  let lastSourceId = config.dryRun ? 0 : await checkpoint(target, config.targetTenantId, entity)
  while (true) {
    const batch = (await source.query(`SELECT * FROM ${quoted(entity)} WHERE ${quoted(entitySpec.key)} > $1 ORDER BY ${quoted(entitySpec.key)} ASC LIMIT $2`, [lastSourceId, config.batchSize])).rows
    if (!batch.length) break
    if (config.dryRun) {
      for (const row of batch) {
        try { await transformRow(ctx, entitySpec, row, sourceColumns, targetColumns) }
        catch (error) { recordException(ctx, entity, row[entitySpec.key], error); state.exceptions += 1 }
        state.processed += 1
      }
    } else {
      const client = await target.connect()
      try {
        await client.query('BEGIN')
        for (const row of batch) {
          const sourceId = Number(row[entitySpec.key])
          const mapped = await mappedId(client, config.targetTenantId, entity, sourceId)
          if (mapped) { state.reused += 1; state.processed += 1; continue }
          const data = await transformRow({ ...ctx, target: client }, entitySpec, row, sourceColumns, targetColumns)
          let targetId = await findNatural(client, config.targetTenantId, entitySpec, data)
          if (targetId) state.reused += 1
          else { targetId = await insertRow(client, entity, data); state.inserted += 1 }
          await saveMap(client, ctx, entity, sourceId, targetId)
          state.processed += 1
        }
        lastSourceId = Number(batch.at(-1)[entitySpec.key])
        await saveCheckpoint(client, ctx, entity, lastSourceId)
        await client.query('COMMIT')
      } catch (error) { await client.query('ROLLBACK'); throw new Error(`${entity} batch after ${lastSourceId}: ${error instanceof Error ? error.message : error}`) }
      finally { client.release() }
    }
    lastSourceId = Number(batch.at(-1)[entitySpec.key])
    log('batch', { entity, lastSourceId, processed: state.processed, inserted: state.inserted, reused: state.reused, exceptions: state.exceptions })
  }
  if (!config.dryRun) await backfillDeferredForeign(ctx, entitySpec)
  log('entity-complete', { entity, ...state })
}

async function transformRow(ctx, entitySpec, row, sourceColumns, targetColumns) {
  const data = { tenantId: ctx.config.targetTenantId }
  for (const [name, meta] of targetColumns) {
    if (name === 'id' || name === 'tenantId') continue
    if (name === 'createdBy') data[name] = meta.nullable ? null : ctx.actorUserId
    else if (sourceColumns.has(name) && row[name] !== undefined) data[name] = row[name]
  }
  for (const [targetField, reference] of Object.entries(entitySpec.foreign)) {
    const [referenceEntity, sourceField = targetField] = Array.isArray(reference) ? reference : [reference, targetField]
    const sourceId = row[sourceField]
    data[targetField] = sourceId === null || sourceId === undefined ? null : await resolveMap(ctx, referenceEntity, Number(sourceId))
  }
  for (const [targetField, reference] of Object.entries(entitySpec.deferredForeign)) {
    const [referenceEntity, sourceField = targetField] = Array.isArray(reference) ? reference : [reference, targetField]
    const sourceId = row[sourceField]
    if (ctx.config.dryRun && sourceId !== null && sourceId !== undefined) await resolveMap(ctx, referenceEntity, Number(sourceId))
    data[targetField] = null
  }
  if (entitySpec.transform) Object.assign(data, await entitySpec.transform(ctx, row, data))
  rewriteEntityObjectReferences(entitySpec.entity, data, ctx.config)
  for (const [name, meta] of targetColumns) {
    if (name === 'id') continue
    if (meta.dataType === 'ARRAY' && data[name] === null && !meta.nullable) data[name] = []
    if (data[name] === undefined && !meta.nullable && !meta.defaulted) throw new Error(`${entitySpec.entity}.${name} 缺少必填映射`)
    if ((meta.dataType === 'json' || meta.dataType === 'jsonb') && data[name] !== undefined && data[name] !== null && typeof data[name] !== 'string') data[name] = JSON.stringify(data[name])
  }
  return Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined))
}

async function backfillDeferredForeign(ctx, entitySpec) {
  for (const [targetField, reference] of Object.entries(entitySpec.deferredForeign)) {
    const [referenceEntity, sourceField = targetField] = Array.isArray(reference) ? reference : [reference, targetField]
    let lastSourceId = 0
    while (true) {
      const rows = (await ctx.source.query(
        `SELECT ${quoted(entitySpec.key)} AS "sourceId", ${quoted(sourceField)} AS "referenceId" FROM ${quoted(entitySpec.entity)} WHERE ${quoted(entitySpec.key)} > $1 AND ${quoted(sourceField)} IS NOT NULL ORDER BY ${quoted(entitySpec.key)} LIMIT $2`,
        [lastSourceId, ctx.config.batchSize],
      )).rows
      if (!rows.length) break
      const client = await ctx.target.connect()
      try {
        await client.query('BEGIN')
        for (const row of rows) {
          const [targetId, referenceId] = await Promise.all([
            mappedId(client, ctx.config.targetTenantId, entitySpec.entity, Number(row.sourceId)),
            mappedId(client, ctx.config.targetTenantId, referenceEntity, Number(row.referenceId)),
          ])
          if (!targetId || !referenceId) throw new Error(`${entitySpec.entity}.${targetField} 延迟外键缺少 ID 映射`)
          await client.query(
            `UPDATE ${quoted(entitySpec.entity)} SET ${quoted(targetField)}=$1 WHERE "tenantId"=$2 AND id=$3`,
            [referenceId, ctx.config.targetTenantId, targetId],
          )
        }
        await client.query('COMMIT')
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      } finally {
        client.release()
      }
      lastSourceId = Number(rows.at(-1).sourceId)
    }
  }
}

async function resolveMap(ctx, entity, sourceId) {
  if (ctx.config.dryRun) {
    const spec = ENTITY_SPECS.find(item => item.entity === entity)
    const result = await ctx.source.query(`SELECT 1 FROM ${quoted(entity)} WHERE ${quoted(spec?.key || 'id')}=$1`, [sourceId])
    if (!result.rowCount) throw new Error(`${entity} 源外键 ${sourceId} 不存在`)
    return sourceId
  }
  const id = await mappedId(ctx.target, ctx.config.targetTenantId, entity, sourceId)
  if (!id) throw new Error(`${entity} 源 ID ${sourceId} 尚未映射`)
  return id
}

export async function mappedId(client, tenantId, entity, sourceId) {
  const result = await client.query('SELECT "targetId" FROM peach_migration_id_map WHERE "targetTenantId"=$1 AND entity=$2 AND "sourceId"=$3', [tenantId, entity, sourceId])
  return result.rows[0] ? Number(result.rows[0].targetId) : null
}
export async function saveMap(client, ctx, entity, sourceId, targetId) {
  await client.query('INSERT INTO peach_migration_id_map ("targetTenantId",entity,"sourceId","targetId","lastRunId") VALUES ($1,$2,$3,$4,$5) ON CONFLICT ("targetTenantId",entity,"sourceId") DO UPDATE SET "targetId"=EXCLUDED."targetId","lastRunId"=EXCLUDED."lastRunId","updatedAt"=now()', [ctx.config.targetTenantId, entity, sourceId, targetId, ctx.runId])
}
async function checkpoint(target, tenantId, entity) { const result = await target.query('SELECT "lastSourceId" FROM peach_migration_checkpoint WHERE "targetTenantId"=$1 AND entity=$2', [tenantId, entity]); return Number(result.rows[0]?.lastSourceId || 0) }
async function saveCheckpoint(client, ctx, entity, sourceId) { await client.query('INSERT INTO peach_migration_checkpoint ("targetTenantId",entity,"lastSourceId","lastRunId") VALUES ($1,$2,$3,$4) ON CONFLICT ("targetTenantId",entity) DO UPDATE SET "lastSourceId"=EXCLUDED."lastSourceId","lastRunId"=EXCLUDED."lastRunId","updatedAt"=now()', [ctx.config.targetTenantId, entity, sourceId, ctx.runId]) }

async function findNatural(client, tenantId, entitySpec, data) {
  if (!entitySpec.natural.length || entitySpec.natural.some(field => data[field] === null || data[field] === undefined)) return null
  const clauses = ['"tenantId"=$1', ...entitySpec.natural.map((field, index) => `${quoted(field)} IS NOT DISTINCT FROM $${index + 2}`)]
  const result = await client.query(`SELECT id FROM ${quoted(entitySpec.entity)} WHERE ${clauses.join(' AND ')} LIMIT 1`, [tenantId, ...entitySpec.natural.map(field => data[field])])
  return result.rows[0]?.id ? Number(result.rows[0].id) : null
}

async function validateSourceNaturals(ctx, entitySpec) {
  if (!entitySpec.sourceNatural.length) return
  const columnsSql = entitySpec.sourceNatural.map(quoted).join(', ')
  const duplicates = (await ctx.source.query(
    `SELECT ${columnsSql}, count(*)::int AS "duplicateCount" FROM ${quoted(entitySpec.entity)} GROUP BY ${columnsSql} HAVING count(*) > 1 LIMIT 20`,
  )).rows
  if (!duplicates.length) return
  const message = `${entitySpec.entity} 源库存在重复自然键 (${duplicates.length} 组)`
  if (ctx.config.dryRun) {
    ctx.report.exceptions.push({ entity: entitySpec.entity, sourceId: null, message })
    ctx.log('exception', { entity: entitySpec.entity, sourceId: null, message })
  } else throw new Error(message)
}
async function insertRow(client, entity, data) {
  const names = Object.keys(data); const values = Object.values(data)
  const result = await client.query(`INSERT INTO ${quoted(entity)} (${names.map(quoted).join(',')}) VALUES (${names.map((_, index) => `$${index + 1}`).join(',')}) RETURNING id`, values)
  return Number(result.rows[0].id)
}
async function columns(pool, table) {
  const rows = (await pool.query('SELECT "column_name", "is_nullable", "column_default", "is_identity", "data_type" FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=$1', [table])).rows
  return new Map(rows.map(row => [row.column_name, { nullable: row.is_nullable === 'YES', defaulted: row.column_default !== null || row.is_identity === 'YES', dataType: row.data_type }]))
}

async function enrichCustomer(ctx, row) {
  if (!row.userId) return { passwordHash: null, wechatOpenId: null, wechatUnionId: null }
  const user = (await ctx.source.query('SELECT password, "wechatOpenId", "wechatUnionId" FROM "User" WHERE id=$1', [row.userId])).rows[0]
  return { passwordHash: user?.password ?? null, wechatOpenId: user?.wechatOpenId ?? null, wechatUnionId: user?.wechatUnionId ?? null }
}
async function defaultWarehouse(ctx) {
  if (ctx.defaultWarehouse) return ctx.defaultWarehouse
  const row = (await ctx.source.query('SELECT id FROM "Warehouse" WHERE "deletedAt" IS NULL ORDER BY "isDefault" DESC,id LIMIT 1')).rows[0]
  if (!row) throw new Error('源库缺少可用仓库，无法补齐订单明细仓库')
  ctx.defaultWarehouse = await resolveMap(ctx, 'Warehouse', Number(row.id))
  return ctx.defaultWarehouse
}
async function enrichOrderItem(ctx, row) {
  const shipment = (await ctx.source.query('SELECT si."warehouseId" FROM "ShipmentItem" si JOIN "Shipment" s ON s.id=si."shipmentId" WHERE s."orderId"=$1 AND si."skuId"=$2 ORDER BY si.id LIMIT 1', [row.orderId, row.skuId])).rows[0]
  return { warehouseId: shipment ? await resolveMap(ctx, 'Warehouse', Number(shipment.warehouseId)) : await defaultWarehouse(ctx) }
}
async function enrichShipmentItem(ctx, row) {
  const sourceOrderItem = (await ctx.source.query('SELECT oi.id FROM "OrderItem" oi JOIN "Shipment" s ON s."orderId"=oi."orderId" WHERE s.id=$1 AND oi."skuId"=$2 ORDER BY oi.id LIMIT 1', [row.shipmentId, row.skuId])).rows[0]
  if (!sourceOrderItem) throw new Error(`ShipmentItem ${row.id} 无法匹配 OrderItem`)
  return { orderItemId: await resolveMap(ctx, 'OrderItem', Number(sourceOrderItem.id)) }
}
async function enrichSaleReturn(ctx, row) {
  const shipment = (await ctx.source.query('SELECT "orderId" FROM "Shipment" WHERE id=$1', [row.shipmentId])).rows[0]
  if (!shipment) throw new Error(`SaleReturn ${row.id} 的 Shipment 不存在`)
  return { orderId: await resolveMap(ctx, 'Order', Number(shipment.orderId)) }
}
async function enrichSaleReturnItem(ctx, row) {
  const match = (await ctx.source.query('SELECT si.id AS "shipmentItemId",oi.id AS "orderItemId",si."costSnapshot" FROM "SaleReturn" sr JOIN "Shipment" s ON s.id=sr."shipmentId" JOIN "ShipmentItem" si ON si."shipmentId"=s.id AND si."skuId"=$2 JOIN "OrderItem" oi ON oi."orderId"=s."orderId" AND oi."skuId"=$2 WHERE sr.id=$1 ORDER BY si.id,oi.id LIMIT 1', [row.returnId, row.skuId])).rows[0]
  if (!match) throw new Error(`SaleReturnItem ${row.id} 无法匹配发货/订单明细`)
  return { shipmentItemId: await resolveMap(ctx, 'ShipmentItem', Number(match.shipmentItemId)), orderItemId: await resolveMap(ctx, 'OrderItem', Number(match.orderItemId)), costSnapshot: match.costSnapshot }
}
async function enrichPayment(ctx, row) { return { outTradeNo: row.outTradeNo || `LEGACY-PAY-${ctx.config.targetTenantId}-${row.id}`, callbackToken: deterministicToken(ctx.config.targetTenantId, 'Payment', row.id), createdBy: null } }
async function enrichPaymentRefund(ctx, row) { return { callbackToken: deterministicToken(ctx.config.targetTenantId, 'PaymentRefund', row.id), createdBy: null } }
async function customerForUser(ctx, userId) {
  const customer = (await ctx.source.query('SELECT id FROM "Customer" WHERE "userId"=$1', [userId])).rows[0]
  if (!customer) throw new Error(`User ${userId} 没有 Customer 档案`)
  return resolveMap(ctx, 'Customer', Number(customer.id))
}
async function enrichCustomerOwned(ctx, row) { return { customerId: await customerForUser(ctx, row.userId) } }
async function enrichReview(ctx, row) { return { customerId: row.customerId ? await resolveMap(ctx, 'Customer', Number(row.customerId)) : await customerForUser(ctx, row.userId) } }
async function enrichCouponReceive(ctx, row) {
  const order = (await ctx.source.query('SELECT id FROM "Order" WHERE "couponReceiveId"=$1', [row.id])).rows[0]
  return { orderId: order ? await resolveMap(ctx, 'Order', Number(order.id)) : null }
}
const INVENTORY_BIZ_ENTITIES = {
  PURCHASE: 'PurchaseReceipt', PURCHASE_RECEIPT: 'PurchaseReceipt', PURCHASE_RETURN: 'PurchaseReturn',
  ORDER: 'Order', SALE: 'Shipment', SHIPMENT: 'Shipment', SALE_RETURN: 'SaleReturn', MALL_SALE_RETURN: 'SaleReturn',
  TRANSFER: 'Transfer', TRANSFER_CANCEL: 'Transfer', ADJUST: 'Adjustment', ADJUSTMENT: 'Adjustment', INITIALIZE: 'Inventory',
}
const BALANCE_BIZ_ENTITIES = {
  ORDER: 'Order', MALL_ORDER: 'Order', MALL_ORDER_CANCEL: 'Order', SALE: 'Order', PAYMENT: 'Payment', REFUND: 'PaymentRefund',
  BALANCE_RECHARGE: 'BalanceRechargeOrder', MALL_RECHARGE: 'BalanceRechargeOrder', MALL_RECHARGE_REFUND: 'BalanceRechargeOrder', RECHARGE: 'BalanceRechargeOrder',
}
async function remapBizId(ctx, row, entityMap) {
  const sourceId = row.bizId
  const entity = entityMap[String(row.bizType || '').toUpperCase()]
  if (sourceId === null || sourceId === undefined) return sourceId
  if (!entity) throw new Error(`无法重映射 ${row.bizType || '(空)'} 的 bizId ${sourceId}`)
  return resolveMap(ctx, entity, Number(sourceId))
}
async function enrichInventoryLog(ctx, row) { return { operationKey: `legacy-inventory-log:${row.id}`, bizId: await remapBizId(ctx, row, INVENTORY_BIZ_ENTITIES) } }
async function enrichBalanceLog(ctx, row) { return { operationKey: `legacy-balance-log:${row.id}`, bizId: await remapBizId(ctx, row, BALANCE_BIZ_ENTITIES) } }
async function enrichRechargePackage(ctx, row) {
  return { bonusAmount: 0 }
}
async function enrichRechargeOrder(ctx, row) { return { callbackToken: deterministicToken(ctx.config.targetTenantId, 'BalanceRechargeOrder', row.id) } }

function recordException(ctx, entity, sourceId, error) {
  const item = { entity, sourceId, message: safe(error instanceof Error ? error.message : String(error)) }
  ctx.report.exceptions.push(item); ctx.log('exception', item)
}

async function reconcile(ctx) {
  const result = {}
  for (const spec of ENTITY_SPECS) {
    const sourceCount = Number((await ctx.source.query(`SELECT count(*)::bigint AS count FROM ${quoted(spec.entity)}`)).rows[0].count)
    const targetCount = Number((await ctx.target.query(`SELECT count(*)::bigint AS count FROM ${quoted(spec.entity)} WHERE "tenantId"=$1`, [ctx.config.targetTenantId])).rows[0].count)
    const mapped = ctx.config.dryRun ? { count: 0, distinctTargetCount: 0 } : (await ctx.target.query('SELECT count(*)::bigint AS count, count(DISTINCT "targetId")::bigint AS "distinctTargetCount" FROM peach_migration_id_map WHERE "targetTenantId"=$1 AND entity=$2', [ctx.config.targetTenantId, spec.entity])).rows[0]
    const mappedCount = Number(mapped.count)
    const distinctTargetCount = Number(mapped.distinctTargetCount)
    result[spec.entity] = { sourceCount, targetTenantCount: targetCount, mappedCount, distinctTargetCount, countMatches: ctx.config.dryRun ? null : sourceCount === mappedCount && sourceCount === distinctTargetCount }
  }
  result.totals = {}
  for (const [name, table, column, where = 'TRUE'] of [
    ['inventoryQuantity', 'Inventory', 'quantity'], ['inventoryLocked', 'Inventory', 'locked'], ['orderPayable', 'Order', 'payable'], ['orderPaid', 'Order', 'paid'],
    ['paymentCompleted', 'Payment', 'amount', `status='COMPLETED'`], ['refundSuccess', 'PaymentRefund', 'amount', `status='SUCCESS'`],
    ['balanceAvailable', 'BalanceAccount', 'availableBalance'], ['balanceLogChange', 'BalanceLog', 'changeAmount'],
  ]) {
    const sourceValue = (await ctx.source.query(`SELECT COALESCE(sum(${quoted(column)}),0)::text AS value FROM ${quoted(table)} WHERE ${where}`)).rows[0].value
    const targetValue = (await ctx.target.query(`SELECT COALESCE(sum(${quoted(column)}),0)::text AS value FROM ${quoted(table)} WHERE "tenantId"=$1 AND ${where}`, [ctx.config.targetTenantId])).rows[0].value
    result.totals[name] = { source: sourceValue, target: targetValue, matches: String(sourceValue) === String(targetValue) }
  }
  result.statuses = {}
  for (const table of ['Purchase', 'PurchaseReceipt', 'PurchaseReturn', 'Transfer', 'Adjustment', 'Order', 'Shipment', 'SaleReturn', 'Payment', 'PaymentRefund', 'CouponReceive', 'BalanceRechargeOrder']) {
    const source = Object.fromEntries((await ctx.source.query(`SELECT status::text,count(*)::int AS count FROM ${quoted(table)} GROUP BY status ORDER BY status`)).rows.map(row => [row.status, row.count]))
    const target = Object.fromEntries((await ctx.target.query(`SELECT status::text,count(*)::int AS count FROM ${quoted(table)} WHERE "tenantId"=$1 GROUP BY status ORDER BY status`, [ctx.config.targetTenantId])).rows.map(row => [row.status, row.count]))
    result.statuses[table] = { source, target, matches: JSON.stringify(source) === JSON.stringify(target) }
  }
  return result
}

async function finishRun(target, ctx, status, error = null) {
  await target.query('INSERT INTO peach_migration_run ("runId","targetTenantId",status,"finishedAt",error) VALUES ($1,$2,$3,now(),$4) ON CONFLICT ("runId") DO UPDATE SET status=EXCLUDED.status,"finishedAt"=now(),error=EXCLUDED.error', [ctx.runId, ctx.config.targetTenantId, status, error])
}
async function startRun(target, ctx) {
  await target.query('INSERT INTO peach_migration_run ("runId","targetTenantId",status) VALUES ($1,$2,\'RUNNING\') ON CONFLICT ("runId") DO UPDATE SET status=\'RUNNING\',"finishedAt"=NULL,error=NULL', [ctx.runId, ctx.config.targetTenantId])
}
async function writeReport(directory, runId, report) { await writeFile(join(directory, `${runId}.json`), `${JSON.stringify(report, null, 2)}\n`, 'utf8') }

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runMigration().catch(error => { logger('unknown', true)('failed', { message: error instanceof Error ? error.message : String(error) }); process.exitCode = 1 })
}

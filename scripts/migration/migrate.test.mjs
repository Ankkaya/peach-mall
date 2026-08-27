import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ENTITY_SPECS,
  assertTargetReadOnlySql,
  deterministicToken,
  mappedId,
  readConfig,
  readOnlyTarget,
  runMigration,
  safe,
  saveMap,
} from './migrate.mjs'
import {
  buildTargetProxyUrl,
  rewriteEntityObjectReferences,
} from './object-references.mjs'

test('readConfig defaults to dry-run and normalizes bounded settings', () => {
  const config = readConfig({ TARGET_TENANT_ID: '42', MIGRATION_BATCH_SIZE: '99999', MIGRATION_ARTIFACT_DIR: './artifacts' })
  assert.equal(config.dryRun, true)
  assert.equal(config.targetTenantId, 42)
  assert.equal(config.batchSize, 5000)
  assert.ok(config.artifactDir.endsWith('/artifacts'))
})

test('readConfig rejects invalid tenants and live runs without both database URLs', () => {
  for (const value of ['', '0', '-1', '1.5', 'tenant']) {
    assert.throws(() => readConfig({ DRY_RUN: 'true', TARGET_TENANT_ID: value }), /TARGET_TENANT_ID/)
  }
  assert.throws(() => readConfig({ DRY_RUN: 'false', TARGET_TENANT_ID: '42' }), /SOURCE_DATABASE_URL/)
  assert.throws(() => readConfig({ DRY_RUN: 'false', TARGET_TENANT_ID: '42', SOURCE_DATABASE_URL: 'postgres://source' }), /SOURCE_DATABASE_URL/)
  assert.throws(() => readConfig({ DRY_RUN: 'false', TARGET_TENANT_ID: '42', SOURCE_DATABASE_URL: 'postgres://source', TARGET_DATABASE_URL: 'postgres://target' }), /FILE_BASE_URL/)
  assert.doesNotThrow(() => readConfig({
    DRY_RUN: 'false',
    TARGET_TENANT_ID: '42',
    SOURCE_DATABASE_URL: 'postgres://source',
    TARGET_DATABASE_URL: 'postgres://target',
    FILE_BASE_URL: 'https://files.example.test',
    FILE_PROXY_SIGNING_SECRET: 'migration-file-secret-at-least-thirty-two',
  }))
})

test('migration plan contains every business model in dependency order', () => {
  const names = ENTITY_SPECS.map(item => item.entity)
  assert.equal(names.length, 51)
  assert.equal(new Set(names).size, names.length)
  for (const name of [
    'Unit', 'Category', 'Brand', 'Product', 'ProductSku', 'Warehouse', 'Supplier', 'Customer',
    'Inventory', 'Purchase', 'PurchaseReceipt', 'PurchaseReturn', 'Transfer', 'Adjustment',
    'Order', 'OrderItem', 'Shipment', 'ShipmentItem', 'SaleReturn', 'Payment', 'PaymentRefund',
    'CustomerAddress', 'Cart', 'Favorite', 'BrowseHistory', 'Review', 'Coupon', 'CouponReceive',
    'BalanceAccount', 'BalanceLog', 'BalanceRechargeOrder', 'PrintTemplate', 'Printer', 'PrinterConfig',
    'MallRechargePackageActivity',
  ]) assert.ok(names.includes(name), `${name} missing from ETL plan`)
  for (const item of ENTITY_SPECS) {
    for (const [field, reference] of Object.entries({ ...item.foreign, ...item.deferredForeign })) {
      const dependency = Array.isArray(reference) ? reference[0] : reference
      const isDeferredSelfReference = dependency === item.entity && field in item.deferredForeign
      assert.ok(isDeferredSelfReference || names.indexOf(dependency) < names.indexOf(item.entity), `${dependency} must precede ${item.entity} (${field})`)
    }
  }
})

test('deterministic migration values and id mappings are stable and tenant scoped', async () => {
  assert.equal(deterministicToken(42, 'Payment', 7), deterministicToken(42, 'Payment', 7))
  assert.notEqual(deterministicToken(42, 'Payment', 7), deterministicToken(43, 'Payment', 7))
  assert.notEqual(deterministicToken(42, 'Payment', 7), deterministicToken(42, 'PaymentRefund', 7))

  const calls = []
  const client = {
    async query(sql, params) {
      calls.push({ sql, params })
      if (sql.startsWith('SELECT')) return { rows: [{ targetId: '900719' }] }
      return { rows: [] }
    },
  }
  assert.equal(await mappedId(client, 42, 'Product', 7), 900719)
  await saveMap(client, { config: { targetTenantId: 42 }, runId: 'run-1' }, 'Product', 7, 900719)
  assert.deepEqual(calls[0].params, [42, 'Product', 7])
  assert.deepEqual(calls[1].params, [42, 'Product', 7, 900719, 'run-1'])
  assert.match(calls[1].sql, /ON CONFLICT/)
})

test('dry-run target wrapper permits reads and rejects DDL, DML, and stacked SQL', async () => {
  const calls = []
  const target = readOnlyTarget({ async query(sql, params) { calls.push({ sql, params }); return { rows: [] } } })
  await target.query('SELECT id FROM "Tenant" WHERE id=$1', [42])
  assert.equal(calls.length, 1)
  for (const sql of [
    'CREATE TABLE unsafe(id int)',
    'INSERT INTO unsafe VALUES (1)',
    'UPDATE unsafe SET id=2',
    'DELETE FROM unsafe',
    'SELECT 1; DROP TABLE unsafe',
    'WITH gone AS (DELETE FROM unsafe RETURNING id) SELECT * FROM gone',
    'SELECT id FROM unsafe FOR UPDATE',
  ]) assert.throws(() => assertTargetReadOnlySql(sql), /DRY_RUN/)
})

test('plan-only dry-run writes an artifact without opening a database', async () => {
  const artifactDir = await mkdtemp(join(tmpdir(), 'peach-migration-test-'))
  try {
    const report = await runMigration(readConfig({ TARGET_TENANT_ID: '42', MIGRATION_ARTIFACT_DIR: artifactDir }))
    assert.equal(report.planOnly, true)
    assert.equal(report.dryRun, true)
    const artifact = JSON.parse(await readFile(join(artifactDir, `${report.runId}.json`), 'utf8'))
    assert.deepEqual(artifact.entities, ENTITY_SPECS.map(({ entity }) => entity))
  } finally {
    await rm(artifactDir, { recursive: true, force: true })
  }
})

test('migration logging redacts credentials and personal contact data', () => {
  const value = safe('phone 138 0013 8000 email user@example.com token=abc123')
  assert.doesNotMatch(value, /user@example\.com/)
  assert.doesNotMatch(value, /138 0013 8000/)
  assert.doesNotMatch(value, /abc123/)
})

test('business object references are rewritten to signed tenant proxy URLs', () => {
  const config = {
    targetTenantId: 42,
    sourceMinioBucket: 'legacy-bucket',
    fileBaseUrl: 'https://files.example.test',
    fileProxySigningSecret: 'migration-file-secret-at-least-thirty-two',
  }
  const direct = buildTargetProxyUrl('products/apple.png', config)
  const parsed = new URL(direct)
  assert.equal(parsed.searchParams.get('filename'), 'tenants/42/products/apple.png')
  assert.match(parsed.searchParams.get('signature'), /^[A-Za-z0-9_-]{43}$/)

  const product = rewriteEntityObjectReferences('Product', {
    mainImage: 'https://legacy-minio.test/legacy-bucket/products/main.png',
    images: ['products/a.png', 'https://cdn.example.test/external.png'],
    detail: '<p><img src="reviews/detail.png"></p>',
  }, config)
  assert.match(product.mainImage, /filename=tenants%2F42%2Fproducts%2Fmain\.png/)
  assert.match(product.images[0], /filename=tenants%2F42%2Fproducts%2Fa\.png/)
  assert.equal(product.images[1], 'https://cdn.example.test/external.png')
  assert.match(product.detail, /filename=tenants%2F42%2Freviews%2Fdetail\.png/)
})

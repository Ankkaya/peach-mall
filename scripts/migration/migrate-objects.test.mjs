import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SOURCE_OBJECT_TABLES, extractObjectKeys, readObjectConfig, targetKey } from './migrate-objects.mjs'
import { reconcileTargetObjectReferences } from './verify-object-references.mjs'

test('object migration defaults to dry-run and requires an explicit tenant', () => {
  assert.equal(readObjectConfig({ TARGET_TENANT_ID: '42' }).dryRun, true)
  assert.throws(() => readObjectConfig({ TARGET_TENANT_ID: '0' }), /TARGET_TENANT_ID/)
  assert.throws(() => readObjectConfig({ TARGET_TENANT_ID: '42', DRY_RUN: 'false' }), /SOURCE_DATABASE_URL/)
  assert.throws(() => readObjectConfig({ TARGET_TENANT_ID: '42', DRY_RUN: 'false', SOURCE_DATABASE_URL: 'postgres://source' }), /SOURCE_MINIO_ENDPOINT/)
  assert.throws(() => readObjectConfig({ TARGET_TENANT_ID: '42', DRY_RUN: 'false', SOURCE_DATABASE_URL: 'postgres://source', SOURCE_MINIO_ENDPOINT: 'http://source', TARGET_MINIO_ENDPOINT: 'http://target' }), /MinIO 凭据/)
})

test('object key extraction finds supported object keys and ignores URLs/traversal', () => {
  const keys = extractObjectKeys([
    { image: 'products/a.png', images: ['categories/c.png', 'https://example.test/x.png', 'http://minio.test/stage6-source/brands/b.png'], nested: { key: 'uploads/u.bin' }, detail: '<img src="reviews/detail.jpg">' },
    { objectKey: '/reviews/r.jpg' },
    { bad: '../products/nope.png', other: 'avatars/a.png' },
  ], { sourceBucket: 'stage6-source' })
  assert.deepEqual(keys, ['avatars/a.png', 'brands/b.png', 'categories/c.png', 'products/a.png', 'reviews/detail.jpg', 'reviews/r.jpg', 'uploads/u.bin'])
})

test('object targets use the tenant storage prefix expected by the application', () => {
  assert.equal(targetKey(7, 'products/a.png'), 'tenants/7/products/a.png')
})

test('object scan covers SKU images and tables whose primary key is not id', () => {
  const specs = new Map(SOURCE_OBJECT_TABLES.map(item => [item.table, item.key]))
  assert.equal(specs.get('ProductSku'), 'id')
  assert.equal(specs.get('ProductMallInfo'), 'productId')
  assert.equal(specs.get('ProductSkuMallInfo'), 'skuId')
})

test('target database proxy filenames reconcile with successful manifest target keys', () => {
  const signature = 'A'.repeat(43)
  const rows = [{
    image: `https://api.example.test/api/files/preview?filename=tenants%2F7%2Fproducts%2Fa.png&signature=${signature}`,
    detail: `<img src="https://api.example.test/api/files/preview?filename=tenants%2F7%2Fproducts%2Fb.png&amp;signature=${signature}">`,
  }]
  const manifest = [
    { targetKey: 'tenants/7/products/a.png', status: 'COPIED' },
    { targetKey: 'tenants/7/products/b.png', status: 'SKIPPED_EXISTS' },
  ]
  const result = reconcileTargetObjectReferences(rows, manifest, 7)
  assert.deepEqual(result.referencedKeys, ['tenants/7/products/a.png', 'tenants/7/products/b.png'])
  assert.deepEqual(result.invalidReferences, [])
  assert.deepEqual(result.missingManifestKeys, [])

  const mismatch = reconcileTargetObjectReferences(rows, manifest.slice(0, 1), 7)
  assert.deepEqual(mismatch.missingManifestKeys, ['tenants/7/products/b.png'])
})

test('object manifest directory can be configured without exposing credentials', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'peach-objects-test-'))
  try {
    const config = readObjectConfig({ TARGET_TENANT_ID: '7', MIGRATION_ARTIFACT_DIR: directory, MIGRATION_OBJECT_MANIFEST: join(directory, 'objects.json'), MINIO_SECRET_KEY: 'secret' })
    assert.equal(config.manifestPath, join(directory, 'objects.json'))
    assert.equal(config.targetSecretKey, 'secret')
    assert.equal(JSON.stringify(config).includes('secret'), true)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

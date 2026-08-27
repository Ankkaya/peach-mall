import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PassThrough } from 'node:stream'
import { extractObjectKeysFromValue, targetObjectKey } from './object-references.mjs'

const require = createRequire(import.meta.url)
const Minio = require('../../backend/node_modules/minio')
const { Pool } = require('../../backend/node_modules/pg')

export function readObjectConfig(env = process.env) {
  const dryRun = !['false', '0', 'no'].includes(String(env.DRY_RUN || 'true').toLowerCase())
  const targetTenantId = Number(env.TARGET_TENANT_ID)
  if (!Number.isInteger(targetTenantId) || targetTenantId <= 0) throw new Error('TARGET_TENANT_ID 必须是正整数')
  if (!dryRun && !env.SOURCE_DATABASE_URL) throw new Error('正式对象迁移必须配置 SOURCE_DATABASE_URL')
  if (!dryRun && (!env.SOURCE_MINIO_ENDPOINT || !env.TARGET_MINIO_ENDPOINT)) throw new Error('正式对象迁移必须配置 SOURCE_MINIO_ENDPOINT 和 TARGET_MINIO_ENDPOINT')
  const sourceAccessKey = env.SOURCE_MINIO_ACCESS_KEY || env.MINIO_ACCESS_KEY
  const sourceSecretKey = env.SOURCE_MINIO_SECRET_KEY || env.MINIO_SECRET_KEY
  const targetAccessKey = env.TARGET_MINIO_ACCESS_KEY || env.MINIO_ACCESS_KEY
  const targetSecretKey = env.TARGET_MINIO_SECRET_KEY || env.MINIO_SECRET_KEY
  if (!dryRun && (!sourceAccessKey || !sourceSecretKey || !targetAccessKey || !targetSecretKey)) throw new Error('正式对象迁移必须通过环境变量注入 MinIO 凭据')
  return {
    dryRun,
    targetTenantId,
    sourceDatabaseUrl: env.SOURCE_DATABASE_URL?.trim(),
    sourceBucket: env.SOURCE_MINIO_BUCKET || 'docker-demo',
    targetBucket: env.TARGET_MINIO_BUCKET || env.MINIO_BUCKET_NAME || 'platform',
    sourceEndpoint: env.SOURCE_MINIO_ENDPOINT,
    targetEndpoint: env.TARGET_MINIO_ENDPOINT,
    sourceAccessKey, sourceSecretKey, targetAccessKey, targetSecretKey,
    batchSize: Math.min(Math.max(Number(env.MIGRATION_BATCH_SIZE || 500), 1), 5000),
    artifactDir: resolve(env.MIGRATION_ARTIFACT_DIR || join(process.cwd(), 'migration-artifacts')),
    manifestPath: resolve(env.MIGRATION_OBJECT_MANIFEST || join(process.cwd(), 'migration-artifacts', 'objects.json')),
  }
}

function client(endpoint, accessKey, secretKey) {
  if (!endpoint) return null
  const parsed = new URL(endpoint.includes('://') ? endpoint : `http://${endpoint}`)
  return new Minio.Client({ endPoint: parsed.hostname, port: Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80)), useSSL: parsed.protocol === 'https:', accessKey, secretKey })
}

export const SOURCE_OBJECT_TABLES = Object.freeze([
  { table: 'Product', key: 'id' },
  { table: 'Category', key: 'id' },
  { table: 'Brand', key: 'id' },
  { table: 'Banner', key: 'id' },
  { table: 'ProductSku', key: 'id' },
  { table: 'ProductMallInfo', key: 'productId' },
  { table: 'ProductSkuMallInfo', key: 'skuId' },
  { table: 'Review', key: 'id' },
])
export function extractObjectKeys(rows, options = {}) {
  const found = new Set()
  rows.forEach(row => extractObjectKeysFromValue(row, options, found))
  return [...found].sort()
}

async function sourceKeys(databaseUrl, sourceBucket, batchSize) {
  if (!databaseUrl) return []
  const pool = new Pool({ connectionString: databaseUrl, max: 2 })
  try {
    const keys = new Set()
    const collect = rows => extractObjectKeys(rows, { sourceBucket }).forEach(key => keys.add(key))
    for (const { table, key } of SOURCE_OBJECT_TABLES) {
      let lastId = 0
      while (true) {
        const result = await pool.query(`SELECT * FROM "${table}" WHERE "${key}" > $1 ORDER BY "${key}" LIMIT $2`, [lastId, batchSize])
        if (!result.rows.length) break
        collect(result.rows)
        lastId = Number(result.rows.at(-1)[key])
      }
    }
    let lastUploadId = 0
    while (true) {
      const upload = await pool.query('SELECT id, "objectKey" FROM "UploadRecord" WHERE id > $1 AND "objectKey" IS NOT NULL ORDER BY id LIMIT $2', [lastUploadId, batchSize])
      if (!upload.rows.length) break
      collect(upload.rows)
      lastUploadId = Number(upload.rows.at(-1).id)
    }
    return [...keys].sort()
  } finally {
    await pool.end()
  }
}

export function targetKey(tenantId, sourceKey) { return targetObjectKey(tenantId, sourceKey) }
async function streamChecksum(stream) {
  const hash = createHash('sha256')
  for await (const chunk of stream) hash.update(chunk)
  return hash.digest('hex')
}
export async function migrateObjects(config = readObjectConfig()) {
  await mkdir(config.artifactDir, { recursive: true })
  let manifest = []
  try { manifest = JSON.parse(await readFile(config.manifestPath, 'utf8')) } catch { /* first pass */ }
  const known = new Map(manifest.map(item => [item.sourceKey, item]))
  const keys = await sourceKeys(config.sourceDatabaseUrl, config.sourceBucket, config.batchSize)
  const source = client(config.sourceEndpoint, config.sourceAccessKey, config.sourceSecretKey)
  const target = config.dryRun ? null : client(config.targetEndpoint, config.targetAccessKey, config.targetSecretKey)
  for (const sourceKey of keys) {
    const item = known.get(sourceKey) || { sourceKey, targetKey: targetKey(config.targetTenantId, sourceKey), status: 'PENDING' }
    if (!source) { item.status = 'PLANNED'; known.set(sourceKey, item); continue }
    try {
      const stat = await source.statObject(config.sourceBucket, sourceKey)
      item.size = stat.size
      item.sourceEtag = stat.etag
      if (config.dryRun) item.status = 'PLANNED'
      else {
        let existing = null
        try { existing = await target.statObject(config.targetBucket, item.targetKey) } catch { /* absent */ }
        let existingChecksum = null
        item.checksum = await streamChecksum(await source.getObject(config.sourceBucket, sourceKey))
        if (existing && Number(existing.size) === Number(stat.size)) existingChecksum = await streamChecksum(await target.getObject(config.targetBucket, item.targetKey))
        item.targetChecksum = existingChecksum
        if (existingChecksum && existingChecksum === item.checksum) item.status = 'SKIPPED_EXISTS'
        else {
          const sourceStream = await source.getObject(config.sourceBucket, sourceKey)
          const forwardingStream = new PassThrough()
          sourceStream.pipe(forwardingStream)
          await target.putObject(config.targetBucket, item.targetKey, forwardingStream, Number(stat.size), { 'Content-Type': stat.metaData?.['content-type'] || 'application/octet-stream', 'x-amz-meta-sha256': item.checksum })
          const copied = await target.statObject(config.targetBucket, item.targetKey)
          item.targetEtag = copied.etag
          item.targetChecksum = await streamChecksum(await target.getObject(config.targetBucket, item.targetKey))
          item.status = 'COPIED'
        }
      }
    } catch (error) {
      item.status = 'FAILED'
      item.error = String(error?.message || error)
    }
    known.set(sourceKey, item)
  }
  manifest = [...known.values()].sort((a, b) => a.sourceKey.localeCompare(b.sourceKey))
  await writeFile(config.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  const summary = { dryRun: config.dryRun, targetTenantId: config.targetTenantId, sourceCount: keys.length, manifestCount: manifest.length, copied: manifest.filter(item => item.status === 'COPIED').length, skipped: manifest.filter(item => item.status === 'SKIPPED_EXISTS').length, failed: manifest.filter(item => item.status === 'FAILED').length, manifestPath: config.manifestPath }
  if (summary.failed) throw new Error(`对象迁移有 ${summary.failed} 个失败项，详见 ${config.manifestPath}`)
  return summary
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) migrateObjects().then(summary => console.log(JSON.stringify(summary))).catch(error => { console.error(error.message); process.exitCode = 1 })

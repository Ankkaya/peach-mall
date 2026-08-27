import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ENTITY_OBJECT_FIELDS, extractTargetProxyObjectKeys } from './object-references.mjs'
import { SOURCE_OBJECT_TABLES } from './migrate-objects.mjs'

const require = createRequire(import.meta.url)
const { Pool } = require('../../backend/node_modules/pg')

export function readVerificationConfig(env = process.env) {
  const targetTenantId = Number(env.TARGET_TENANT_ID)
  const targetDatabaseUrl = env.TARGET_DATABASE_URL?.trim()
  if (!Number.isInteger(targetTenantId) || targetTenantId <= 0) throw new Error('TARGET_TENANT_ID 必须是正整数')
  if (!targetDatabaseUrl) throw new Error('必须配置 TARGET_DATABASE_URL')
  return {
    targetTenantId,
    targetDatabaseUrl,
    batchSize: Math.min(Math.max(Number(env.MIGRATION_BATCH_SIZE || 500), 1), 5000),
    manifestPath: resolve(env.MIGRATION_OBJECT_MANIFEST || resolve(process.cwd(), 'migration-artifacts', 'objects.json')),
  }
}

export function reconcileTargetObjectReferences(rows, manifest, tenantId) {
  const extracted = extractTargetProxyObjectKeys(rows, { tenantId })
  const available = new Set(
    manifest
      .filter(item => ['COPIED', 'SKIPPED_EXISTS'].includes(item.status))
      .map(item => item.targetKey),
  )
  const referencedKeys = [...extracted.keys].sort()
  return {
    referencedKeys,
    invalidReferences: extracted.invalid,
    missingManifestKeys: referencedKeys.filter(key => !available.has(key)),
    manifestTargetKeys: [...available].sort(),
  }
}

export async function verifyTargetObjectReferences(config = readVerificationConfig()) {
  const manifest = JSON.parse(await readFile(config.manifestPath, 'utf8'))
  const pool = new Pool({ connectionString: config.targetDatabaseUrl, max: 2 })
  const rows = []
  try {
    for (const { table, key } of SOURCE_OBJECT_TABLES) {
      const fields = ENTITY_OBJECT_FIELDS[table]
      if (!fields?.length) continue
      let lastId = 0
      while (true) {
        const selected = [key, ...fields].map(field => `"${field}"`).join(', ')
        const page = (await pool.query(
          `SELECT ${selected} FROM "${table}" WHERE "tenantId"=$1 AND "${key}">$2 ORDER BY "${key}" LIMIT $3`,
          [config.targetTenantId, lastId, config.batchSize],
        )).rows
        if (!page.length) break
        rows.push(...page)
        lastId = Number(page.at(-1)[key])
      }
    }
  } finally {
    await pool.end()
  }

  const reconciliation = reconcileTargetObjectReferences(rows, manifest, config.targetTenantId)
  const summary = {
    targetTenantId: config.targetTenantId,
    scannedRows: rows.length,
    referenceCount: reconciliation.referencedKeys.length,
    manifestObjectCount: reconciliation.manifestTargetKeys.length,
    invalidReferenceCount: reconciliation.invalidReferences.length,
    missingManifestCount: reconciliation.missingManifestKeys.length,
    ...reconciliation,
  }
  if (!summary.referenceCount) throw new Error('目标库没有可核验的迁移对象引用')
  if (summary.invalidReferenceCount || summary.missingManifestCount) {
    throw new Error(`对象引用对账失败: invalid=${summary.invalidReferenceCount}, missing=${summary.missingManifestCount}`)
  }
  return summary
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  verifyTargetObjectReferences()
    .then(summary => console.log(JSON.stringify(summary, null, 2)))
    .catch(error => { console.error(error.message); process.exitCode = 1 })
}

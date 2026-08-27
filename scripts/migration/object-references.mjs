import { createHmac } from 'node:crypto'

const SOURCE_OBJECT_PREFIX = /^(?:products|categories|brands|banners|uploads|reviews|users|avatars|files)\//i
export const ENTITY_OBJECT_FIELDS = Object.freeze({
  Category: ['icon', 'image'],
  Brand: ['logo'],
  Banner: ['image'],
  Product: ['mainImage', 'images', 'detail', 'specTemplate'],
  ProductSku: ['image'],
  ProductMallInfo: ['mainImage', 'images', 'detail'],
  ProductSkuMallInfo: ['image'],
  Review: ['images'],
})

export function normalizeSourceObjectKey(value, { sourceBucket = 'docker-demo' } = {}) {
  if (typeof value !== 'string') return null
  const candidate = value.trim()
  if (!candidate || candidate.includes('..') || candidate.includes('\\') || /[\u0000-\u001f\u007f]/.test(candidate)) return null

  let key = candidate
  try {
    const parsed = new URL(candidate, 'http://migration.local')
    if (parsed.pathname.endsWith('/api/files/preview') || parsed.pathname.endsWith('/files/preview')) {
      key = parsed.searchParams.get('filename') || ''
    } else if (/^https?:\/\//i.test(candidate)) {
      const marker = `/${sourceBucket}/`
      if (!parsed.pathname.includes(marker)) return null
      key = decodeURIComponent(parsed.pathname.slice(parsed.pathname.indexOf(marker) + marker.length))
    }
  } catch {
    return null
  }

  key = key.replace(/^\/+/, '')
  key = key.replace(/^tenants\/[1-9][0-9]*\//, '')
  if (!key || key.includes('..') || key.includes('\\') || key.includes('//') || !SOURCE_OBJECT_PREFIX.test(key)) return null
  return key
}

export function targetObjectKey(tenantId, sourceKey) {
  if (!Number.isInteger(Number(tenantId)) || Number(tenantId) <= 0) throw new Error('目标对象 tenantId 无效')
  const normalized = normalizeSourceObjectKey(sourceKey)
  if (!normalized) throw new Error('源对象 key 无效')
  return `tenants/${Number(tenantId)}/${normalized}`
}

export function signProxyObjectKey(objectKey, signingSecret) {
  const secret = String(signingSecret || '').trim()
  if (secret.length < 32) throw new Error('FILE_PROXY_SIGNING_SECRET 必须至少 32 个字符')
  return createHmac('sha256', secret)
    .update(`file-proxy-v1\n${objectKey}`)
    .digest('base64url')
}

export function buildTargetProxyUrl(sourceReference, config) {
  const sourceKey = normalizeSourceObjectKey(sourceReference, { sourceBucket: config.sourceMinioBucket })
  if (!sourceKey) return sourceReference
  const objectKey = targetObjectKey(config.targetTenantId, sourceKey)
  const signature = signProxyObjectKey(objectKey, config.fileProxySigningSecret)
  const path = `/api/files/preview?filename=${encodeURIComponent(objectKey)}&signature=${encodeURIComponent(signature)}`
  return new URL(path, ensureTrailingSlash(config.fileBaseUrl)).toString()
}

export function extractObjectKeysFromValue(value, options = {}, found = new Set()) {
  if (typeof value === 'string') {
    const direct = normalizeSourceObjectKey(value, options)
    if (direct) found.add(direct)
    for (const match of value.matchAll(/(?:src|data-src)\s*=\s*["']([^"']+)["']/gi)) {
      const embedded = normalizeSourceObjectKey(match[1], options)
      if (embedded) found.add(embedded)
    }
    return found
  }
  if (Array.isArray(value)) {
    value.forEach(item => extractObjectKeysFromValue(item, options, found))
    return found
  }
  if (value && typeof value === 'object') {
    Object.values(value).forEach(item => extractObjectKeysFromValue(item, options, found))
  }
  return found
}

export function extractTargetProxyObjectKeys(value, { tenantId } = {}, result = { keys: new Set(), invalid: [] }) {
  if (typeof value === 'string') {
    if (/^https?:\/\//i.test(value.trim())) collectTargetProxyReference(value, tenantId, result)
    for (const match of value.matchAll(/(?:src|data-src)\s*=\s*["']([^"']+)["']/gi)) {
      collectTargetProxyReference(match[1].replaceAll('&amp;', '&'), tenantId, result)
    }
    return result
  }
  if (Array.isArray(value)) {
    value.forEach(item => extractTargetProxyObjectKeys(item, { tenantId }, result))
    return result
  }
  if (value && typeof value === 'object') {
    Object.values(value).forEach(item => extractTargetProxyObjectKeys(item, { tenantId }, result))
  }
  return result
}

function collectTargetProxyReference(value, tenantId, result) {
  if (typeof value !== 'string' || !value.includes('/files/preview')) return
  try {
    const parsed = new URL(value)
    if (!parsed.pathname.endsWith('/api/files/preview') && !parsed.pathname.endsWith('/files/preview')) return
    const filename = parsed.searchParams.get('filename') || ''
    const signature = parsed.searchParams.get('signature') || ''
    const requiredPrefix = `tenants/${Number(tenantId)}/`
    if (!Number.isInteger(Number(tenantId)) || Number(tenantId) <= 0 || !filename.startsWith(requiredPrefix) || filename.includes('..') || filename.includes('\\') || !/^[A-Za-z0-9_-]{43}$/.test(signature)) {
      result.invalid.push(value)
      return
    }
    result.keys.add(filename)
  } catch {
    result.invalid.push(value)
  }
}

export function rewriteEntityObjectReferences(entity, data, config) {
  const fields = ENTITY_OBJECT_FIELDS[entity] || []
  for (const field of fields) {
    if (data[field] === undefined || data[field] === null) continue
    data[field] = rewriteValue(data[field], config, field === 'detail')
  }
  return data
}

function rewriteValue(value, config, richText = false) {
  if (typeof value === 'string') {
    if (richText) {
      return value.replace(
        /((?:src|data-src)\s*=\s*["'])([^"']+)(["'])/gi,
        (_match, prefix, reference, suffix) => `${prefix}${buildTargetProxyUrl(reference, config)}${suffix}`,
      )
    }
    return buildTargetProxyUrl(value, config)
  }
  if (Array.isArray(value)) return value.map(item => rewriteValue(item, config))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rewriteValue(item, config)]))
  }
  return value
}

function ensureTrailingSlash(value) {
  const normalized = String(value || '').trim()
  if (!/^https?:\/\/[^/?#]+(?:\/[^?#]*)?$/i.test(normalized)) throw new Error('FILE_BASE_URL 无效')
  return normalized.endsWith('/') ? normalized : `${normalized}/`
}

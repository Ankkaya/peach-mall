const REDACTED = '[REDACTED]'
const DEFAULT_STRING_LIMIT = 8 * 1024
const URL_KEY = /(?:^|_)(?:filename|href|route|source|url|uri)$/i
const FORBIDDEN_KEYS = new Set([
  'authorization',
  'cookie',
  'setcookie',
  'body',
  'requestbody',
  'responsebody',
  'formdata',
  'form',
  'formvalue',
  'input',
  'inputvalue',
  'localstorage',
  'sessionstorage',
])

function normalizedKey(key: string): string {
  return key.replace(/[^a-z0-9]/gi, '').toLowerCase()
}

function isSensitiveKey(key: string): boolean {
  const normalized = normalizedKey(key)
  return FORBIDDEN_KEYS.has(normalized)
    || /(?:authorization|certificate|cookie|credential|inputvalue|localstorage|password|passwd|privatekey|requestbody|responsebody|secret|sessionstorage|setcookie|token|apikey)$/.test(normalized)
}

function isSensitiveQueryKey(key: string): boolean {
  const normalized = normalizedKey(key)
  return [
    'accesstoken',
    'apikey',
    'auth',
    'authorization',
    'code',
    'cookie',
    'credential',
    'jwt',
    'password',
    'refreshtoken',
    'secret',
    'sig',
    'signature',
    'token',
  ].includes(normalized)
}

function isUrlKey(key: string): boolean {
  return URL_KEY.test(key.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase())
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength
}

export function boundUtf8(value: string, maxBytes: number): string {
  const bytes = new TextEncoder().encode(value)
  if (bytes.byteLength <= maxBytes) return value

  const decoder = new TextDecoder('utf-8', { fatal: false })
  let end = maxBytes
  while (end > 0) {
    const bounded = decoder.decode(bytes.slice(0, end))
    if (!bounded.endsWith('\uFFFD')) return bounded
    end -= 1
  }
  return ''
}

export function sanitizeErrorText(value: unknown, maxBytes = DEFAULT_STRING_LIMIT): string {
  const clean = String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\b(Basic|Bearer)\s+[^\s,;"']+/gi, (_match, scheme: string) => `${scheme} ${REDACTED}`)
    .replace(
      /\b(authorization|code|cookie|jwt|password|passwd|refresh[_-]?token|access[_-]?token|token|secret|sig|signature|api[_-]?key)\s*[:=]\s*([^\s,;]+)/gi,
      (_match, key: string) => `${key}=${REDACTED}`,
    )
  return boundUtf8(clean, maxBytes)
}

export function redactUrl(value: string): string {
  if (!value) return ''
  const absolute = /^[a-z][a-z\d+.-]*:\/\//i.test(value)
  try {
    const parsed = new URL(value, 'https://privacy.invalid')
    if (parsed.username) parsed.username = REDACTED
    if (parsed.password) parsed.password = REDACTED
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (isSensitiveQueryKey(key)) parsed.searchParams.set(key, REDACTED)
    }
    parsed.hash = redactHash(parsed.hash)
    if (absolute) return parsed.toString()
    return `${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    return sanitizeErrorText(
      value.replace(/([?&](?:token|password|code|signature|secret)\s*=)[^&#]*/gi, `$1${encodeURIComponent(REDACTED)}`),
      2_048,
    )
  }
}

function redactHash(hash: string): string {
  if (!hash) return ''
  const raw = hash.slice(1)
  const queryIndex = raw.indexOf('?')
  const prefix = queryIndex >= 0 ? raw.slice(0, queryIndex + 1) : ''
  const query = queryIndex >= 0 ? raw.slice(queryIndex + 1) : raw
  if (!query.includes('=')) return hash
  const params = new URLSearchParams(query)
  for (const key of Array.from(params.keys())) {
    if (isSensitiveQueryKey(key)) params.set(key, REDACTED)
  }
  return `#${prefix}${params.toString()}`
}

export function isAllowedFaroUrl(
  endpoint: string,
  currentOrigin: string,
  allowedOrigins: string[],
): boolean {
  try {
    const pageOrigin = new URL(currentOrigin).origin
    const target = new URL(endpoint, pageOrigin)
    if (!['http:', 'https:'].includes(target.protocol)) return false
    if (target.origin === pageOrigin) return true
    return allowedOrigins.some((allowed) => {
      try {
        return new URL(allowed).origin === target.origin
      } catch {
        return false
      }
    })
  } catch {
    return false
  }
}

function sanitizeValue(value: unknown, key: string, seen: WeakSet<object>, depth: number): unknown {
  if (depth > 12) return '[TRUNCATED]'
  if (typeof value === 'string') {
    return isUrlKey(key) || /^(?:https?:\/\/|\/)[^\s]*[?#]/i.test(value)
      ? redactUrl(value)
      : sanitizeErrorText(value)
  }
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value === 'bigint') return String(value)
  if (typeof value === 'undefined' || typeof value === 'function' || typeof value === 'symbol') return undefined
  if (value instanceof Error) {
    return {
      name: sanitizeErrorText(value.name, 256),
      message: sanitizeErrorText(value.message, 2_000),
      stack: value.stack ? sanitizeErrorText(value.stack, 16 * 1024) : undefined,
    }
  }
  if (typeof value !== 'object') return sanitizeErrorText(value)
  if (seen.has(value)) return '[CIRCULAR]'
  seen.add(value)

  if (Array.isArray(value)) {
    return value.slice(0, 100).map((item) => {
      if (
        normalizedKey(key).endsWith('headers')
        && Array.isArray(item)
        && typeof item[0] === 'string'
        && isSensitiveKey(item[0])
      ) {
        return [sanitizeErrorText(item[0], 128), REDACTED]
      }
      return sanitizeValue(item, key, seen, depth + 1)
    })
  }

  const output: Record<string, unknown> = {}
  const record = value as Record<string, unknown>
  const elementName = String(record.tagName || record.nodeName || '').toLowerCase()
  const isFormElement = ['input', 'select', 'textarea'].includes(elementName)
  for (const [childKey, childValue] of Object.entries(value)) {
    if (isSensitiveKey(childKey) || isFormElement && normalizedKey(childKey) === 'value') continue
    const sanitized = sanitizeValue(childValue, childKey, seen, depth + 1)
    if (sanitized !== undefined) output[childKey] = sanitized
  }
  return output
}

export function sanitizeFaroItem<T>(item: T): T {
  return sanitizeValue(item, '', new WeakSet(), 0) as T
}

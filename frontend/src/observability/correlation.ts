export type CorrelationScope = 'tenant' | 'platform' | 'refresh'

export interface CorrelationContext {
  requestId?: string
  traceId?: string
}

type HeaderContainer = Record<string, unknown> & {
  get?: (name: string) => unknown
  set?: (name: string, value: string) => unknown
}

const VALID_REQUEST_ID = /^[A-Za-z0-9_.:-]{1,128}$/
const TRACEPARENT = /^00-([\da-f]{32})-([\da-f]{16})-[\da-f]{2}$/i
const correlations = new Map<CorrelationScope, CorrelationContext>()

export function isValidRequestId(value: unknown): value is string {
  return typeof value === 'string' && VALID_REQUEST_ID.test(value)
}

export function extractTraceId(traceparent: unknown): string | undefined {
  if (typeof traceparent !== 'string') return undefined
  const match = TRACEPARENT.exec(traceparent.trim())
  if (!match) return undefined
  const traceId = match[1].toLowerCase()
  const parentId = match[2].toLowerCase()
  if (/^0{32}$/.test(traceId) || /^0{16}$/.test(parentId)) return undefined
  return traceId
}

function readHeader(headers: HeaderContainer | undefined, name: string): unknown {
  if (!headers) return undefined
  const fromGetter = headers.get?.(name)
  if (fromGetter !== undefined && fromGetter !== null) return fromGetter
  const key = Object.keys(headers).find((candidate) => candidate.toLowerCase() === name.toLowerCase())
  return key ? headers[key] : undefined
}

function writeHeader(headers: HeaderContainer, name: string, value: string): void {
  if (typeof headers.set === 'function') {
    headers.set(name, value)
    return
  }
  const existing = Object.keys(headers).find((candidate) => candidate.toLowerCase() === name.toLowerCase())
  headers[existing || name] = value
}

function newRequestId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID()
  const random = Math.random().toString(16).slice(2)
  return `web-${Date.now().toString(36)}-${random}`.slice(0, 128)
}

export function ensureRequestCorrelation(headers: HeaderContainer, scope: CorrelationScope): string {
  const existing = readHeader(headers, 'X-Request-Id')
  const requestId = isValidRequestId(existing) ? existing : newRequestId()
  writeHeader(headers, 'X-Request-Id', requestId)
  correlations.set(scope, { ...correlations.get(scope), requestId })
  return requestId
}

export function captureResponseCorrelation(
  headers: HeaderContainer | undefined,
  scope: CorrelationScope,
  fallbackRequestId?: string,
): CorrelationContext {
  const responseRequestId = readHeader(headers, 'X-Request-Id')
  const requestId = isValidRequestId(responseRequestId)
    ? responseRequestId
    : isValidRequestId(fallbackRequestId)
      ? fallbackRequestId
      : correlations.get(scope)?.requestId
  const traceId = extractTraceId(readHeader(headers, 'traceparent')) || correlations.get(scope)?.traceId
  const context = { requestId, traceId }
  correlations.set(scope, context)
  return context
}

export function getLastCorrelation(scope: CorrelationScope): CorrelationContext {
  return { ...correlations.get(scope) }
}

export function resetCorrelations(): void {
  correlations.clear()
}

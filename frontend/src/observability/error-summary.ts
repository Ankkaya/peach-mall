import { isValidRequestId } from './correlation.ts'
import { boundUtf8, redactUrl, sanitizeErrorText } from './privacy.ts'

const FINGERPRINT_WINDOW_MS = 60_000
const fingerprintTimes = new Map<string, number>()

export interface FrontendErrorEvent {
  fingerprint: string
  message: string
  stack?: string
  route?: string
  buildVersion: string
  browser?: string
  requestId?: string
  traceId?: string
  occurredAt: string
}

export interface ErrorSummaryContext {
  route?: string
  buildVersion: string
  browser?: string
  requestId?: string
  traceId?: string
  occurredAt?: string
}

interface SummarySubmissionOptions {
  apiBaseUrl: string
  appId: string
  tenantId?: string
  platform: boolean
  fetchImpl?: typeof fetch
}

export function shouldSendFingerprint(fingerprint: string, now = Date.now()): boolean {
  const previous = fingerprintTimes.get(fingerprint)
  if (previous !== undefined && now - previous < FINGERPRINT_WINDOW_MS) return false
  fingerprintTimes.set(fingerprint, now)

  if (fingerprintTimes.size > 1_000) {
    for (const [key, timestamp] of fingerprintTimes) {
      if (now - timestamp >= FINGERPRINT_WINDOW_MS) fingerprintTimes.delete(key)
    }
    while (fingerprintTimes.size > 1_000) {
      const oldest = fingerprintTimes.keys().next().value
      if (!oldest) break
      fingerprintTimes.delete(oldest)
    }
  }
  return true
}

export function resetFingerprintThrottle(): void {
  fingerprintTimes.clear()
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function errorDetails(error: unknown): { message: string; stack?: string } {
  if (error instanceof Error) return { message: error.message || error.name, stack: error.stack }
  if (typeof error === 'string') return { message: error }
  return { message: 'Unknown frontend error' }
}

export async function createFrontendErrorSummary(
  error: unknown,
  context: ErrorSummaryContext,
): Promise<FrontendErrorEvent> {
  const details = errorDetails(error)
  const message = sanitizeErrorText(details.message, 2_000) || 'Frontend error'
  const stack = details.stack ? sanitizeErrorText(details.stack, 16 * 1024) : undefined
  const route = context.route ? boundUtf8(redactUrl(context.route), 512) : undefined
  const browser = context.browser ? sanitizeErrorText(context.browser, 512) : undefined
  const requestId = isValidRequestId(context.requestId) ? context.requestId : undefined
  const traceId = context.traceId && /^[a-f0-9]{32}$/i.test(context.traceId)
    ? context.traceId.toLowerCase()
    : undefined
  const fingerprint = await sha256Hex(`${message}\n${stack || ''}`)

  return {
    fingerprint,
    message,
    ...(stack ? { stack } : {}),
    ...(route ? { route } : {}),
    buildVersion: context.buildVersion,
    ...(browser ? { browser } : {}),
    ...(requestId ? { requestId } : {}),
    ...(traceId ? { traceId } : {}),
    occurredAt: context.occurredAt || new Date().toISOString(),
  }
}

function summaryEndpoint(apiBaseUrl: string): string {
  return `${apiBaseUrl.replace(/\/$/, '')}/observability/frontend-errors`
}

export async function submitFrontendErrorSummary(
  event: Partial<FrontendErrorEvent>,
  options: SummarySubmissionOptions,
): Promise<boolean> {
  if (!options.appId || typeof options.fetchImpl !== 'function' && typeof fetch !== 'function') return false
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Observability-App-Id': options.appId,
  }
  if (!options.platform && options.tenantId) headers['x-tenant-id'] = options.tenantId

  try {
    const fetcher = options.fetchImpl || fetch
    const response = await fetcher(summaryEndpoint(options.apiBaseUrl), {
      method: 'POST',
      credentials: 'omit',
      headers,
      body: JSON.stringify(event),
      keepalive: true,
    })
    return response.ok
  } catch {
    return false
  }
}

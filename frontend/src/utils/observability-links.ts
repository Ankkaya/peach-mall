export interface GrafanaLinkBaseOptions {
  baseUrl: string | null | undefined
  currentOrigin: string
  allowedOrigins: readonly string[]
}

export interface GrafanaLogsLinkOptions extends GrafanaLinkBaseOptions {
  requestId: string
  startTime: string
  endTime: string
}

export interface GrafanaTraceLinkOptions extends GrafanaLinkBaseOptions {
  traceId: string
}

const HTTP_PROTOCOLS = new Set(['http:', 'https:'])
const DOWNLOAD_PATH = /^\/api\/log-(archives|exports)\/download\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function parseHttpUrl(value: string, base?: string): URL | null {
  try {
    const url = base ? new URL(value, base) : new URL(value)
    if (!HTTP_PROTOCOLS.has(url.protocol) || url.username || url.password) return null
    return url
  } catch {
    return null
  }
}

function allowedOriginSet(origins: readonly string[]): Set<string> {
  const result = new Set<string>()
  for (const value of origins) {
    const parsed = parseHttpUrl(value.trim())
    if (parsed && parsed.href === `${parsed.origin}/`) result.add(parsed.origin)
  }
  return result
}

export function resolveGrafanaBaseUrl(
  value: string | null | undefined,
  currentOrigin: string,
  allowedOrigins: readonly string[],
): string | null {
  if (!value?.trim()) return null
  const origin = parseHttpUrl(currentOrigin)
  if (!origin) return null
  const candidate = parseHttpUrl(value.trim(), `${origin.origin}/`)
  if (!candidate) return null
  if (candidate.origin !== origin.origin && !allowedOriginSet(allowedOrigins).has(candidate.origin)) return null
  return candidate.href
}

export function buildGrafanaLogsUrl(options: GrafanaLogsLinkOptions): string | null {
  if (!options.requestId) return null
  const base = resolveGrafanaBaseUrl(options.baseUrl, options.currentOrigin, options.allowedOrigins)
  if (!base) return null
  const url = new URL('explore', base.endsWith('/') ? base : `${base}/`)
  const panes = {
    logs: {
      datasource: 'loki',
      queries: [{
        refId: 'A',
        expr: `{service_name=~".+"} | json | requestId = ${JSON.stringify(options.requestId)}`,
        queryType: 'range',
      }],
      range: { from: options.startTime, to: options.endTime },
    },
  }
  url.searchParams.set('schemaVersion', '1')
  url.searchParams.set('panes', JSON.stringify(panes))
  return url.href
}

export function buildGrafanaTraceUrl(options: GrafanaTraceLinkOptions): string | null {
  if (!/^[a-f0-9]{32}$/i.test(options.traceId)) return null
  const base = resolveGrafanaBaseUrl(options.baseUrl, options.currentOrigin, options.allowedOrigins)
  if (!base) return null
  const url = new URL('explore', base.endsWith('/') ? base : `${base}/`)
  const panes = {
    traces: {
      datasource: 'tempo',
      queries: [{ refId: 'A', queryType: 'traceql', query: `{ trace:id = "${options.traceId}" }` }],
    },
  }
  url.searchParams.set('schemaVersion', '1')
  url.searchParams.set('panes', JSON.stringify(panes))
  return url.href
}

export function resolveSafeLogDownloadUrl(value: string, currentOrigin: string): string | null {
  const origin = parseHttpUrl(currentOrigin)
  if (!origin) return null
  const candidate = parseHttpUrl(value, `${origin.origin}/`)
  if (!candidate || candidate.origin !== origin.origin || !DOWNLOAD_PATH.test(candidate.pathname)) return null
  if (!candidate.searchParams.get('token')) return null
  return `${candidate.pathname}${candidate.search}`
}

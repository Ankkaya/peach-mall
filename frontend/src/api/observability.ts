import {
  buildGrafanaLogsUrl,
  buildGrafanaTraceUrl,
  resolveGrafanaBaseUrl,
  resolveSafeLogDownloadUrl,
} from '@/utils/observability-links'

export interface ObservabilityLinkConfig {
  grafanaBaseUrl: string | null
  currentOrigin: string
  allowedOrigins: string[]
}

function environment(): ImportMetaEnv {
  return (import.meta as ImportMeta & { env?: ImportMetaEnv }).env ?? ({} as ImportMetaEnv)
}

function currentOrigin(): string {
  return typeof window === 'undefined' ? 'http://localhost' : window.location.origin
}

export function getObservabilityLinkConfig(): ObservabilityLinkConfig {
  const env = environment()
  const origin = currentOrigin()
  const allowedOrigins = (env.VITE_GRAFANA_ALLOWED_ORIGINS || '')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean)
  return {
    grafanaBaseUrl: resolveGrafanaBaseUrl(env.VITE_GRAFANA_BASE_URL, origin, allowedOrigins),
    currentOrigin: origin,
    allowedOrigins,
  }
}

export function getGrafanaLogsLink(requestId: string, startTime: string, endTime: string): string | null {
  const config = getObservabilityLinkConfig()
  return buildGrafanaLogsUrl({
    baseUrl: config.grafanaBaseUrl,
    currentOrigin: config.currentOrigin,
    allowedOrigins: config.allowedOrigins,
    requestId,
    startTime,
    endTime,
  })
}

export function getGrafanaTraceLink(traceId: string): string | null {
  const config = getObservabilityLinkConfig()
  return buildGrafanaTraceUrl({
    baseUrl: config.grafanaBaseUrl,
    currentOrigin: config.currentOrigin,
    allowedOrigins: config.allowedOrigins,
    traceId,
  })
}

export function navigateToSafeLogDownload(url: string): boolean {
  if (typeof window === 'undefined') return false
  const safeUrl = resolveSafeLogDownloadUrl(url, window.location.origin)
  if (!safeUrl) return false
  window.location.assign(safeUrl)
  return true
}


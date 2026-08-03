export type ObservabilityMode = 'basic' | 'full'

const BASIC_OBSERVABILITY_PATHS = new Set([
  '/system/logs',
  '/system/logs/operations',
  '/system/logs/logins',
  '/platform/logs/operations',
  '/platform/logs/logins',
])

export function parseObservabilityMode(value?: string): ObservabilityMode {
  const normalized = value?.trim().toLowerCase() || 'basic'
  if (normalized === 'basic' || normalized === 'full') return normalized
  throw new Error('VITE_OBSERVABILITY_MODE 必须是 basic 或 full')
}

export const OBSERVABILITY_MODE = parseObservabilityMode(
  import.meta.env?.VITE_OBSERVABILITY_MODE,
)

export function isFullObservabilityEnabled(
  mode: ObservabilityMode = OBSERVABILITY_MODE,
): boolean {
  return mode === 'full'
}

export function isObservabilityPathAvailable(
  path: string | undefined,
  mode: ObservabilityMode = OBSERVABILITY_MODE,
): boolean {
  if (!path || mode === 'full') return true

  const normalizedPath = path
    .split(/[?#]/, 1)[0]
    .replace(/\/+$/, '') || '/'
  const isLogPath = normalizedPath.startsWith('/system/logs/')
    || normalizedPath === '/system/logs'
    || normalizedPath.startsWith('/platform/logs/')
    || normalizedPath === '/platform/logs'

  return !isLogPath || BASIC_OBSERVABILITY_PATHS.has(normalizedPath)
}

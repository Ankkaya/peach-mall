import { isAllowedFaroUrl } from './privacy.ts'
import type { ObservabilityMode } from './observability-mode.ts'

interface FrontendObservabilityConfig {
  mode: ObservabilityMode
  faroEnabled?: string
  faroUrl?: string
  currentOrigin: string
  allowedOrigins: string[]
}

export interface FrontendObservabilityPlan {
  installErrorReporting: boolean
  initializeFaro: boolean
}

export function resolveFrontendObservabilityPlan(
  config: FrontendObservabilityConfig,
): FrontendObservabilityPlan {
  if (config.mode !== 'full') {
    return {
      installErrorReporting: false,
      initializeFaro: false,
    }
  }

  const faroUrl = config.faroUrl?.trim() || ''
  return {
    installErrorReporting: true,
    initializeFaro: config.faroEnabled === 'true'
      && faroUrl.length > 0
      && isAllowedFaroUrl(faroUrl, config.currentOrigin, config.allowedOrigins),
  }
}

export function initializeFaroSafely<T>(enabled: boolean, initializer: () => T): T | undefined {
  if (!enabled) return undefined
  try {
    return initializer()
  } catch {
    return undefined
  }
}

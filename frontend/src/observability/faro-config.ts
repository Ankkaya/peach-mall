import { isAllowedFaroUrl } from './privacy.ts'

interface FrontendObservabilityConfig {
  faroEnabled?: string
  faroUrl?: string
  currentOrigin: string
  allowedOrigins: string[]
}

export interface FrontendObservabilityPlan {
  installErrorReporting: true
  initializeFaro: boolean
}

export function resolveFrontendObservabilityPlan(
  config: FrontendObservabilityConfig,
): FrontendObservabilityPlan {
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

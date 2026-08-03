import { getWebInstrumentations, initializeFaro } from '@grafana/faro-web-sdk'
import { TracingInstrumentation } from '@grafana/faro-web-tracing'
import type { App } from 'vue'
import type { Router } from 'vue-router'
import { getTenantId } from '@/utils/tenant'
import { getLastCorrelation, type CorrelationScope } from './correlation.ts'
import { initializeFaroSafely, resolveFrontendObservabilityPlan } from './faro-config.ts'
import { OBSERVABILITY_MODE } from './observability-mode.ts'
import {
  createFrontendErrorSummary,
  shouldSendFingerprint,
  submitFrontendErrorSummary,
} from './error-summary.ts'
import { redactUrl, sanitizeErrorText, sanitizeFaroItem } from './privacy.ts'
import {
  readRootVisualState,
  shouldReportWhiteScreen,
  WHITE_SCREEN_DELAY_MS,
  WHITE_SCREEN_MESSAGE,
} from './white-screen.ts'

type FaroInstance = ReturnType<typeof initializeFaro>

let activeFaro: FaroInstance | undefined
let errorReportingInstalled = false
let routerReportingInstalled = false
let whiteScreenReportingInstalled = false
let whiteScreenReported = false

function isPlatformRoute(pathname: string): boolean {
  return pathname === '/platform' || pathname.startsWith('/platform/')
}

function activeScope(): Exclude<CorrelationScope, 'refresh'> {
  return isPlatformRoute(window.location.pathname) ? 'platform' : 'tenant'
}

function appIdForScope(scope: Exclude<CorrelationScope, 'refresh'>): string {
  return scope === 'platform'
    ? import.meta.env.VITE_OBSERVABILITY_PLATFORM_APP_ID || ''
    : import.meta.env.VITE_OBSERVABILITY_TENANT_APP_ID || ''
}

async function reportFrontendError(error: unknown, pushToFaro = true): Promise<void> {
  const scope = activeScope()
  const correlation = getLastCorrelation(scope)
  const route = redactUrl(`${window.location.pathname}${window.location.search}${window.location.hash}`)
  const normalizedError = error instanceof Error
    ? new Error(sanitizeErrorText(error.message, 2_000))
    : new Error(sanitizeErrorText(error, 2_000))
  if (error instanceof Error && error.stack) {
    normalizedError.stack = sanitizeErrorText(error.stack, 16 * 1024)
  }

  if (pushToFaro && activeFaro) {
    try {
      activeFaro.api.pushError(normalizedError, {
        context: {
          ...(correlation.requestId ? { requestId: correlation.requestId } : {}),
          ...(correlation.traceId ? { traceId: correlation.traceId } : {}),
          route,
        },
      })
    } catch {
      // Observability must never break the application or trigger another report.
    }
  }

  try {
    const summary = await createFrontendErrorSummary(normalizedError, {
      route,
      buildVersion: import.meta.env.VITE_APP_VERSION || 'unknown',
      browser: navigator.userAgent,
      requestId: correlation.requestId,
      traceId: correlation.traceId,
    })
    if (!shouldSendFingerprint(summary.fingerprint)) return

    await submitFrontendErrorSummary(summary, {
      apiBaseUrl: import.meta.env.VITE_API_BASE_URL || '/api',
      appId: appIdForScope(scope),
      platform: scope === 'platform',
      tenantId: scope === 'tenant' ? getTenantId() : undefined,
    })
  } catch {
    // Error reporting is deliberately fail-silent to prevent recursive storms.
  }
}

function installGlobalErrorReporting(app: App): void {
  if (errorReportingInstalled) return
  errorReportingInstalled = true
  const previousVueErrorHandler = app.config.errorHandler
  app.config.errorHandler = (error, instance, info) => {
    void reportFrontendError(error)
    previousVueErrorHandler?.(error, instance, info)
  }

  window.addEventListener('unhandledrejection', (event) => {
    void reportFrontendError(event.reason, false)
  })
  window.addEventListener('error', (event) => {
    if (event.error) {
      void reportFrontendError(event.error, false)
      return
    }
    const target = event.target
    if (target instanceof HTMLScriptElement || target instanceof HTMLLinkElement || target instanceof HTMLImageElement) {
      const source = target instanceof HTMLLinkElement ? target.href : target.src
      void reportFrontendError(new Error(`Resource failed to load: ${redactUrl(source)}`))
    }
  }, true)
}

function installWhiteScreenReporting(): void {
  if (whiteScreenReportingInstalled) return
  whiteScreenReportingInstalled = true
  const inspect = () => {
    window.setTimeout(() => {
      if (whiteScreenReported) return
      if (!shouldReportWhiteScreen(readRootVisualState(document.querySelector('#app')))) return
      whiteScreenReported = true
      void reportFrontendError(new Error(WHITE_SCREEN_MESSAGE))
    }, WHITE_SCREEN_DELAY_MS)
  }
  if (document.readyState === 'complete') inspect()
  else window.addEventListener('load', inspect, { once: true })
}

function installRouterReporting(router: Router): void {
  if (routerReportingInstalled) return
  routerReportingInstalled = true
  router.afterEach((to, from) => {
    if (!activeFaro) return
    try {
      activeFaro.api.pushEvent('vue_router_navigation', {
        from: redactUrl(from.fullPath),
        to: redactUrl(to.fullPath),
      }, 'navigation')
      const span = activeFaro.api.getOTEL()?.trace
        .getTracer('platform-template-vue-router')
        .startSpan('vue.route.change', {
          attributes: {
            'route.from': redactUrl(from.fullPath),
            'route.to': redactUrl(to.fullPath),
          },
        })
      span?.end()
    } catch {
      // Navigation must not depend on telemetry availability.
    }
  })
}

export function initializeFrontendObservability(app: App, router: Router): FaroInstance | undefined {
  if (typeof window === 'undefined') return undefined
  const faroUrl = (import.meta.env.VITE_FARO_URL || '').trim()
  const allowedOrigins = (import.meta.env.VITE_FARO_ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
  const plan = resolveFrontendObservabilityPlan({
    mode: OBSERVABILITY_MODE,
    faroEnabled: import.meta.env.VITE_FARO_ENABLED,
    faroUrl,
    currentOrigin: window.location.origin,
    allowedOrigins,
  })
  try {
    if (plan.installErrorReporting) {
      installGlobalErrorReporting(app)
      installWhiteScreenReporting()
    }
  } catch {
    // A broken telemetry hook must not prevent Vue from mounting.
  }
  try {
    installRouterReporting(router)
  } catch {
    // A broken telemetry hook must not prevent Vue from mounting.
  }
  if (!plan.initializeFaro) return undefined

  const ignoredUrls = [faroUrl, '/observability/frontend-errors']
  activeFaro = initializeFaroSafely(plan.initializeFaro, () => initializeFaro({
    url: faroUrl,
    app: {
      name: import.meta.env.VITE_FARO_APP_NAME || 'platform-template-frontend',
      environment: import.meta.env.VITE_APP_ENV || import.meta.env.MODE,
      version: import.meta.env.VITE_APP_VERSION || 'unknown',
    },
    beforeSend: (item) => sanitizeFaroItem(item),
    ignoreUrls: ignoredUrls,
    instrumentations: [
      ...getWebInstrumentations({
        captureConsole: false,
        enablePerformanceInstrumentation: true,
      }),
      new TracingInstrumentation({
        instrumentationOptions: {
          propagateTraceHeaderCorsUrls: [window.location.origin],
        },
      }),
    ],
  }))
  if (!activeFaro) return undefined

  return activeFaro
}

export function getFaro(): FaroInstance | undefined {
  return activeFaro
}

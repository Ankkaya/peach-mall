interface ImportMetaEnv {
  readonly MODE: string
  readonly VITE_API_BASE_URL: string
  readonly VITE_OBSERVABILITY_MODE?: 'basic' | 'full'
  readonly VITE_API_PROXY_TARGET?: string
  readonly VITE_API_PROXY_STRIP_PREFIX?: string
  readonly VITE_FILE_BASE_URL?: string
  readonly VITE_TENANT_ID?: string
  readonly VITE_FARO_ENABLED?: 'true' | 'false'
  readonly VITE_FARO_URL?: string
  readonly VITE_FARO_ALLOWED_ORIGINS?: string
  readonly VITE_FARO_APP_NAME?: string
  readonly VITE_APP_ENV?: string
  readonly VITE_APP_VERSION?: string
  readonly VITE_OBSERVABILITY_TENANT_APP_ID?: string
  readonly VITE_OBSERVABILITY_PLATFORM_APP_ID?: string
  readonly VITE_GRAFANA_BASE_URL?: string
  readonly VITE_GRAFANA_ALLOWED_ORIGINS?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

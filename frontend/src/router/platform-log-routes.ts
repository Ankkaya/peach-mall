import type { RouteRecordRaw } from 'vue-router'
import type { ObservabilityMode } from '@/observability/observability-mode'

export interface PlatformHomeCandidate {
  path: string
  permission: string
}

const BASIC_PLATFORM_HOME_CANDIDATES: readonly PlatformHomeCandidate[] = [
  { path: '/platform/tenants', permission: 'platform:tenant:view' },
  { path: '/platform/accounts', permission: 'platform:account:view' },
  { path: '/platform/menus', permission: 'platform:menu:view' },
  { path: '/platform/plans', permission: 'platform:plan:view' },
  { path: '/platform/subscriptions', permission: 'platform:subscription:view' },
  { path: '/platform/logs/operations', permission: 'platform:log:audit:view' },
  { path: '/platform/logs/logins', permission: 'platform:log:login:view' },
]

const FULL_PLATFORM_HOME_CANDIDATES: readonly PlatformHomeCandidate[] = [
  { path: '/platform/logs/errors', permission: 'platform:log:error:view' },
  { path: '/platform/logs/alerts', permission: 'platform:log:alert:view' },
  { path: '/platform/logs/archives', permission: 'platform:log:archive:view' },
]

export function platformHomeCandidates(mode: ObservabilityMode): PlatformHomeCandidate[] {
  return mode === 'full'
    ? [...BASIC_PLATFORM_HOME_CANDIDATES, ...FULL_PLATFORM_HOME_CANDIDATES]
    : [...BASIC_PLATFORM_HOME_CANDIDATES]
}

export function findFirstPlatformHome(
  hasPermission: (permission: string) => boolean,
  mode: ObservabilityMode,
): string | null {
  return platformHomeCandidates(mode).find(candidate => hasPermission(candidate.permission))?.path ?? null
}

const BASIC_PLATFORM_LOG_ROUTES = [
  {
    path: 'logs/operations',
    name: 'platform-log-operations',
    component: () => import('@/views/platform/logs/operations.vue'),
    meta: { platform: true, title: '平台操作审计', permission: 'platform:log:audit:view' },
  },
  {
    path: 'logs/logins',
    name: 'platform-log-logins',
    component: () => import('@/views/platform/logs/logins.vue'),
    meta: { platform: true, title: '平台登录安全', permission: 'platform:log:login:view' },
  },
] as const satisfies readonly RouteRecordRaw[]

const FULL_PLATFORM_LOG_ROUTES = [
  {
    path: 'logs/errors',
    name: 'platform-log-errors',
    component: () => import('@/views/platform/logs/errors.vue'),
    meta: { platform: true, title: '平台异常中心', permission: 'platform:log:error:view' },
  },
  {
    path: 'logs/alerts',
    name: 'platform-log-alerts',
    component: () => import('@/views/platform/logs/alerts.vue'),
    meta: { platform: true, title: '平台告警记录', permission: 'platform:log:alert:view' },
  },
  {
    path: 'logs/archives',
    name: 'platform-log-archives',
    component: () => import('@/views/platform/logs/archives.vue'),
    meta: { platform: true, title: '平台归档管理', permission: 'platform:log:archive:view' },
  },
] as const satisfies readonly RouteRecordRaw[]

export function platformLogRoutes(mode: ObservabilityMode): RouteRecordRaw[] {
  return mode === 'full'
    ? [...BASIC_PLATFORM_LOG_ROUTES, ...FULL_PLATFORM_LOG_ROUTES]
    : [...BASIC_PLATFORM_LOG_ROUTES]
}

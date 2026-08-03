import type { RouteRecordRaw } from 'vue-router'
import type { ObservabilityMode } from '@/observability/observability-mode'

const BASIC_SYSTEM_LOG_ROUTES = [
  {
    path: 'logs/operations',
    name: 'system-logs-operations',
    component: () => import('@/views/system/logs/operations.vue'),
    meta: { title: '操作审计', permission: 'system:audit:view' },
  },
  {
    path: 'logs/logins',
    name: 'system-logs-logins',
    component: () => import('@/views/system/logs/logins.vue'),
    meta: { title: '登录安全', permission: 'system:login-log:view' },
  },
] as const satisfies readonly RouteRecordRaw[]

const FULL_SYSTEM_LOG_ROUTES = [
  {
    path: 'logs/overview',
    name: 'system-logs-overview',
    component: () => import('@/views/system/logs/overview.vue'),
    meta: { title: '可观测性总览', permission: 'system:observability:overview' },
  },
  {
    path: 'logs/access',
    name: 'system-logs-access',
    component: () => import('@/views/system/logs/access.vue'),
    meta: { title: 'API 访问日志', permission: 'system:access-log:view' },
  },
  {
    path: 'logs/errors',
    name: 'system-logs-errors',
    component: () => import('@/views/system/logs/errors.vue'),
    meta: { title: '异常中心', permission: 'system:error-log:view' },
  },
  {
    path: 'logs/jobs',
    name: 'system-logs-jobs',
    component: () => import('@/views/system/logs/jobs.vue'),
    meta: { title: '任务日志', permission: 'system:job-log:view' },
  },
  {
    path: 'logs/alerts',
    name: 'system-logs-alerts',
    component: () => import('@/views/system/logs/alerts.vue'),
    meta: { title: '告警记录', permission: 'system:alert:view' },
  },
  {
    path: 'logs/archives',
    name: 'system-logs-archives',
    component: () => import('@/views/system/logs/archives.vue'),
    meta: { title: '归档管理', permission: 'system:log-archive:view' },
  },
] as const satisfies readonly RouteRecordRaw[]

export function systemLogParentRoute(mode: ObservabilityMode): RouteRecordRaw {
  return {
    path: 'logs',
    name: 'system-logs',
    redirect: mode === 'full'
      ? '/system/logs/overview'
      : '/system/logs/operations',
    meta: { title: '日志与安全' },
  }
}

export function systemLogRoutes(mode: ObservabilityMode): RouteRecordRaw[] {
  return mode === 'full'
    ? [...BASIC_SYSTEM_LOG_ROUTES, ...FULL_SYSTEM_LOG_ROUTES]
    : [...BASIC_SYSTEM_LOG_ROUTES]
}

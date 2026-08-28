import {
  OBSERVABILITY_MODE,
  type ObservabilityMode,
} from '../observability/observability-mode.ts'

export interface PlatformNavigationItem<TIcon = unknown> {
  title: string
  key?: string
  path?: string
  permission?: string
  icon?: TIcon
  children?: PlatformNavigationItem<TIcon>[]
}

export type PlatformNavigationIcon =
  | 'dashboard'
  | 'settings'
  | 'person'
  | 'menu'
  | 'business'
  | 'people'
  | 'pricing'
  | 'receipt'
  | 'logs'
  | 'audit'
  | 'login'
  | 'error'
  | 'alert'
  | 'archive'

const PLATFORM_NAVIGATION_BASE: readonly PlatformNavigationItem<PlatformNavigationIcon>[] = [
  {
    title: '平台总览',
    path: '/platform/dashboard',
    icon: 'dashboard',
  },
  {
    title: '系统管理',
    key: 'platform-system',
    icon: 'settings',
    children: [
      { title: '平台账号', path: '/platform/accounts', permission: 'platform:account:view', icon: 'person' },
      { title: '菜单管理', path: '/platform/menus', permission: 'platform:menu:view', icon: 'menu' },
    ],
  },
  {
    title: '租户运营',
    key: 'tenant-operations',
    icon: 'business',
    children: [
      { title: '租户管理', path: '/platform/tenants', permission: 'platform:tenant:view', icon: 'people' },
      { title: '套餐管理', path: '/platform/plans', permission: 'platform:plan:view', icon: 'pricing' },
      { title: '订阅管理', path: '/platform/subscriptions', permission: 'platform:subscription:view', icon: 'receipt' },
    ],
  },
  {
    title: '日志与安全',
    key: 'platform-logs',
    icon: 'logs',
  },
]

const BASIC_PLATFORM_LOG_NAVIGATION: readonly PlatformNavigationItem<PlatformNavigationIcon>[] = [
  { title: '操作审计', path: '/platform/logs/operations', permission: 'platform:log:audit:view', icon: 'audit' },
  { title: '登录安全', path: '/platform/logs/logins', permission: 'platform:log:login:view', icon: 'login' },
]

const FULL_PLATFORM_LOG_NAVIGATION: readonly PlatformNavigationItem<PlatformNavigationIcon>[] = [
  { title: '异常中心', path: '/platform/logs/errors', permission: 'platform:log:error:view', icon: 'error' },
  { title: '告警记录', path: '/platform/logs/alerts', permission: 'platform:log:alert:view', icon: 'alert' },
  { title: '归档管理', path: '/platform/logs/archives', permission: 'platform:log:archive:view', icon: 'archive' },
]

export function platformNavigation(
  mode: ObservabilityMode,
): PlatformNavigationItem<PlatformNavigationIcon>[] {
  return PLATFORM_NAVIGATION_BASE.map(item => (
    item.key === 'platform-logs'
      ? {
          ...item,
          children: mode === 'full'
            ? [...BASIC_PLATFORM_LOG_NAVIGATION, ...FULL_PLATFORM_LOG_NAVIGATION]
            : [...BASIC_PLATFORM_LOG_NAVIGATION],
        }
      : { ...item, children: item.children?.map(child => ({ ...child })) }
  ))
}

export const PLATFORM_NAVIGATION: readonly PlatformNavigationItem<PlatformNavigationIcon>[] =
  platformNavigation(OBSERVABILITY_MODE)

export function filterPlatformNavigation<TIcon>(
  menus: readonly PlatformNavigationItem<TIcon>[],
  hasPermission: (permission: string) => boolean,
): PlatformNavigationItem<TIcon>[] {
  const visible: PlatformNavigationItem<TIcon>[] = []
  for (const menu of menus) {
    const children = menu.children
      ? filterPlatformNavigation(menu.children, hasPermission)
      : undefined
    if (children?.length || (!menu.children && (!menu.permission || hasPermission(menu.permission)))) {
      visible.push({ ...menu, children })
    }
  }
  return visible
}

export function isTenantNavigationPath(path?: string): boolean {
  return !path || (path !== '/platform' && !path.startsWith('/platform/'))
}

export function findPlatformMenuTrail<TIcon>(
  menus: readonly PlatformNavigationItem<TIcon>[],
  path: string,
): PlatformNavigationItem<TIcon>[] {
  const walk = (
    items: readonly PlatformNavigationItem<TIcon>[],
    parents: PlatformNavigationItem<TIcon>[] = [],
  ): PlatformNavigationItem<TIcon>[] => {
    for (const item of items) {
      const nextParents = [...parents, item]
      if (item.path === path) {
        return nextParents
      }

      if (item.children?.length) {
        const found = walk(item.children, nextParents)
        if (found.length) {
          return found
        }
      }
    }

    return []
  }

  return walk(menus)
}

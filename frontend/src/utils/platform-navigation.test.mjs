import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  PLATFORM_NAVIGATION,
  findPlatformMenuTrail,
  platformNavigation,
} from './platform-navigation.ts'
const platformMenusPageSource = readFileSync(
  new URL('../views/platform/menus/index.vue', import.meta.url),
  'utf8',
)

const menus = [
  {
    title: '租户运营',
    key: 'tenant-operations',
    children: [
      { title: '租户管理', path: '/platform/tenants' },
      { title: '套餐管理', path: '/platform/plans' },
    ],
  },
]

test('finds a breadcrumb trail from the platform menu tree', () => {
  const trail = findPlatformMenuTrail(menus, '/platform/plans')

  assert.deepEqual(
    trail.map(item => item.title),
    ['租户运营', '套餐管理'],
  )
})

test('returns an empty trail when the path is not in the platform menu tree', () => {
  assert.deepEqual(findPlatformMenuTrail(menus, '/platform/unknown'), [])
})

test('places platform menu management under platform system management', () => {
  const systemGroup = PLATFORM_NAVIGATION.find(item => item.key === 'platform-system')
  const tenantGroup = PLATFORM_NAVIGATION.find(item => item.key === 'tenant-operations')

  assert.ok(systemGroup.children.some(item => item.path === '/platform/menus'))
  assert.equal(tenantGroup.children.some(item => item.path === '/platform/menus'), false)
})

test('keeps platform appearance settings out of the menu tree', () => {
  const systemGroup = PLATFORM_NAVIGATION.find(item => item.key === 'platform-system')
  assert.equal(systemGroup.children.some(item => item.path === '/platform/settings'), false)
})

test('places the platform dashboard first in the navigation', () => {
  assert.equal(PLATFORM_NAVIGATION[0].path, '/platform/dashboard')
  assert.equal(PLATFORM_NAVIGATION[0].title, '平台总览')
})

test('limits the platform log navigation to audit pages in basic mode', () => {
  const basicLogGroup = platformNavigation('basic').find(item => item.key === 'platform-logs')
  const fullLogGroup = platformNavigation('full').find(item => item.key === 'platform-logs')

  assert.deepEqual(
    basicLogGroup.children.map(item => item.path),
    ['/platform/logs/operations', '/platform/logs/logins'],
  )
  assert.equal(fullLogGroup.children.length, 5)
})

test('does not expose a tenant selector on the global platform menu page', () => {
  assert.doesNotMatch(platformMenusPageSource, /selectedTenantId/)
  assert.doesNotMatch(platformMenusPageSource, /getPlatformTenants/)
  assert.doesNotMatch(platformMenusPageSource, /请选择租户/)
})

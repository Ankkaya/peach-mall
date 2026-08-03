import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { isObservabilityPathAvailable } from '../observability/observability-mode.ts'
import {
  systemLogParentRoute,
  systemLogRoutes,
} from '../router/system-log-routes.ts'
import { platformLogRoutes } from '../router/platform-log-routes.ts'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')

test('registers mode-aware log routes with granular read permissions', () => {
  assert.deepEqual(
    systemLogRoutes('basic').map(route => route.path),
    ['logs/operations', 'logs/logins'],
  )
  assert.ok(systemLogRoutes('full').some(route => route.path === 'logs/archives'))
  assert.deepEqual(
    platformLogRoutes('basic').map(route => route.path),
    ['logs/operations', 'logs/logins'],
  )
  assert.ok(platformLogRoutes('full').some(route => route.path === 'logs/errors'))

  const routes = read('../router/system-log-routes.ts')
  const expected = [
    ["logs/overview", 'system:observability:overview'],
    ["logs/operations", 'system:audit:view'],
    ["logs/logins", 'system:login-log:view'],
    ["logs/access", 'system:access-log:view'],
    ["logs/errors", 'system:error-log:view'],
    ["logs/jobs", 'system:job-log:view'],
    ["logs/alerts", 'system:alert:view'],
    ["logs/archives", 'system:log-archive:view'],
  ]

  for (const [path, permission] of expected) {
    const start = routes.indexOf(`path: '${path}'`)
    assert.notEqual(start, -1, `missing ${path}`)
    assert.ok(routes.slice(start, start + 280).includes(`permission: '${permission}'`), `${path} must require ${permission}`)
  }
  assert.equal(routes.includes("meta: { title: '操作日志', permission: 'system:log:view' }"), false)
})

test('redirects the tenant log parent to a route registered in the selected mode', () => {
  assert.equal(systemLogParentRoute('basic').redirect, '/system/logs/operations')
  assert.equal(systemLogParentRoute('full').redirect, '/system/logs/overview')
  assert.equal(systemLogRoutes('basic').some(route => route.path === 'logs/overview'), false)
  assert.equal(systemLogRoutes('full').some(route => route.path === 'logs/overview'), true)

  const router = read('../router/index.ts')
  assert.ok(router.includes('systemLogParentRoute(OBSERVABILITY_MODE)'))
})

test('rejects advanced database menu paths in basic mode', () => {
  assert.equal(isObservabilityPathAvailable('/system/logs/operations', 'basic'), true)
  assert.equal(isObservabilityPathAvailable('/system/logs/errors', 'basic'), false)

  const tenantLayout = read('../views/layout/index.vue')
  assert.ok(tenantLayout.includes('isObservabilityPathAvailable(menu.path, OBSERVABILITY_MODE)'))
})

test('keeps managed actions behind granular permissions and same-origin download navigation', () => {
  const errors = read('../views/system/logs/errors.vue')
  const alerts = read('../views/system/logs/alerts.vue')
  const archives = read('../views/system/logs/archives.vue')
  const exports = read('../views/system/logs/components/AsyncLogExportModal.vue')

  assert.ok(errors.includes("hasPermission('system:error-log:process')"))
  assert.ok(alerts.includes("hasPermission('system:alert:ack')"))
  assert.ok(archives.includes("hasPermission('system:log-archive:manage')"))
  assert.ok(archives.includes('navigateToSafeLogDownload'))
  assert.ok(exports.includes('navigateToSafeLogDownload'))
  assert.equal(archives.includes('window.open'), false)
  assert.equal(exports.includes('window.open'), false)
})

test('uses precise log API types without any escape hatch', () => {
  const api = read('../api/system-logs.ts')
  assert.equal(/\bany\b/.test(api), false)
  for (const endpoint of [
    '/system-logs/operations', '/system-logs/logins', '/system-logs/access',
    '/system-logs/errors/backend', '/system-logs/errors/frontend', '/system-logs/jobs',
    '/system-logs/alerts', '/system-logs/archives', '/system-logs/exports',
  ]) assert.ok(api.includes(endpoint), `missing ${endpoint}`)
})

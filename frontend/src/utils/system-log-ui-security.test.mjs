import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')

test('registers every tenant log route with its granular read permission', () => {
  const router = read('../router/index.ts')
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
    const start = router.indexOf(`path: '${path}'`)
    assert.notEqual(start, -1, `missing ${path}`)
    assert.ok(router.slice(start, start + 280).includes(`permission: '${permission}'`), `${path} must require ${permission}`)
  }
  assert.equal(router.includes("meta: { title: '操作日志', permission: 'system:log:view' }"), false)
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


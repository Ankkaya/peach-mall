import assert from 'node:assert/strict'
import test from 'node:test'
import {
  findFirstPlatformHome,
  platformHomeCandidates,
  platformLogRoutes,
} from '../router/platform-log-routes.ts'
import {
  filterPlatformNavigation,
  isTenantNavigationPath,
  platformNavigation,
} from './platform-navigation.ts'
import { setPlatformToken } from './platform-auth.ts'
import { __requestObservabilityTesting } from '../api/request.ts'
import {
  getPlatformAlert,
  getPlatformAlerts,
  getPlatformArchive,
  getPlatformArchiveDownload,
  getPlatformArchives,
  getPlatformError,
  getPlatformErrors,
  getPlatformExportDownload,
  getPlatformExportStatus,
  getPlatformLogin,
  getPlatformLogins,
  getPlatformOperation,
  getPlatformOperations,
  mergePlatformArchiveRestore,
  requestPlatformLogExport,
  stagePlatformArchiveRestore,
} from '../api/platform-logs.ts'

function createStorage() {
  const values = new Map()
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  }
}

function responsePayload(url) {
  if (url === '/platform/logs/errors') {
    return {
      list: [
        { id: 1, source: 'backend' },
        { id: 2, source: 'frontend' },
      ],
      total: 2,
      page: 1,
      pageSize: 20,
    }
  }
  if (/\/(operations|logins|alerts|archives)$/.test(url)) {
    return { list: [], total: 0, page: 1, pageSize: 20 }
  }
  if (url.endsWith('/restore/stage')) return { archiveId: 'archive-1', stagedCount: 2 }
  if (url.endsWith('/restore/merge')) return { archiveId: 'archive-1', mergedCount: 2 }
  if (url === '/platform/logs/exports') return { jobId: 'job-1', status: 'PENDING' }
  if (url.endsWith('/download')) return { url: '/api/log-exports/download/job-1?token=signed', expiresIn: 60 }
  if (url.includes('/exports/')) {
    return { jobId: 'job-1', status: 'COMPLETED', recordCount: 2, expiresAt: '2026-08-01T00:00:00.000Z', error: null }
  }
  return { id: 1 }
}

test('every platform log API uses the platform token and never sends a tenant header', async () => {
  globalThis.localStorage = createStorage()
  globalThis.localStorage.setItem('tenant_id', '987')
  globalThis.localStorage.setItem('token', 'tenant-token-must-not-be-used')
  setPlatformToken('platform-log-token')

  const requests = []
  __requestObservabilityTesting.platformInstance.defaults.adapter = async config => {
    requests.push(config)
    return {
      data: { code: 0, message: 'ok', data: responsePayload(config.url) },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    }
  }

  const range = {
    page: 1,
    pageSize: 20,
    startTime: '2026-07-30T00:00:00.000Z',
    endTime: '2026-07-31T00:00:00.000Z',
  }
  await getPlatformOperations(range)
  await getPlatformOperation(1)
  await getPlatformLogins(range)
  await getPlatformLogin(1)
  const errors = await getPlatformErrors(range)
  await getPlatformError('backend', 1)
  await getPlatformError('frontend', 2)
  await getPlatformAlerts(range)
  await getPlatformAlert(1)
  await getPlatformArchives(range)
  await getPlatformArchive(1)
  await getPlatformArchiveDownload('archive-1')
  await stagePlatformArchiveRestore('archive-1')
  await mergePlatformArchiveRestore('archive-1', '恢复演练工单 OBS-1001')
  await requestPlatformLogExport({
    logType: 'backend-error',
    startTime: range.startTime,
    endTime: range.endTime,
  })
  await getPlatformExportStatus('job-1')
  await getPlatformExportDownload('job-1')

  assert.deepEqual(errors.list.map(row => row.source), ['backend', 'frontend'])
  assert.equal(requests.length, 17)
  for (const request of requests) {
    const headers = request.headers.toJSON()
    assert.equal(headers.Authorization, 'Bearer platform-log-token')
    assert.equal(Object.keys(headers).some(key => ['tenant_id', 'x-tenant-id'].includes(key.toLowerCase())), false)
    assert.match(request.url, /^\/platform\/logs\//)
  }
})

test('a platform log 401 clears only the platform session and redirects only to platform login', async () => {
  globalThis.localStorage = createStorage()
  globalThis.localStorage.setItem('token', 'tenant-token-must-survive')
  setPlatformToken('expired-platform-token')
  globalThis.window = { location: { href: 'https://admin.example.com/platform/logs/alerts' } }

  __requestObservabilityTesting.platformInstance.defaults.adapter = async config => {
    throw {
      config,
      response: {
        status: 401,
        data: { code: 401, message: 'expired' },
        headers: {},
        config,
      },
    }
  }

  await assert.rejects(() => getPlatformAlert(1))
  assert.equal(globalThis.window.location.href, '/platform/login')
  assert.equal(globalThis.localStorage.getItem('platformToken'), null)
  assert.equal(globalThis.localStorage.getItem('token'), 'tenant-token-must-survive')
})

test('platform log routes and layout navigation are permission-scoped platform-only boundaries', () => {
  const expected = [
    ['/platform/logs/operations', 'platform:log:audit:view'],
    ['/platform/logs/logins', 'platform:log:login:view'],
    ['/platform/logs/errors', 'platform:log:error:view'],
    ['/platform/logs/alerts', 'platform:log:alert:view'],
    ['/platform/logs/archives', 'platform:log:archive:view'],
  ]

  const fullRoutes = platformLogRoutes('full')
  assert.deepEqual(
    fullRoutes.map(route => [`/platform/${route.path}`, route.meta.permission]),
    expected,
  )
  assert.ok(fullRoutes.every(route => route.meta.platform === true))

  const onlyErrorPermission = permission => permission === 'platform:log:error:view'
  assert.equal(findFirstPlatformHome(onlyErrorPermission, 'full'), '/platform/logs/errors')
  assert.equal(findFirstPlatformHome(onlyErrorPermission, 'basic'), null)
  const visible = filterPlatformNavigation(platformNavigation('full'), onlyErrorPermission)
  assert.deepEqual(
    visible.flatMap(group => group.children ?? []).map(item => item.path),
    ['/platform/logs/errors'],
  )

  assert.ok(platformHomeCandidates('full').some(candidate => candidate.path === '/platform/logs/archives'))
  for (const [path] of expected) assert.equal(isTenantNavigationPath(path), false)
  assert.equal(isTenantNavigationPath('/system/logs/errors'), true)
})

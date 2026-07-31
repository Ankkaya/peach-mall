import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clearAuthTokens,
  getAccessToken,
  getRefreshToken,
  setAuthTokens,
  shouldRefreshAccessToken,
} from './auth-refresh.ts'
import {
  captureResponseCorrelation,
  ensureRequestCorrelation,
  extractTraceId,
  getLastCorrelation,
  isValidRequestId,
  resetCorrelations,
} from '../observability/correlation.ts'

function createStorage() {
  const values = new Map()
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  }
}

test('stores and clears access and refresh tokens together', () => {
  globalThis.localStorage = createStorage()

  setAuthTokens({ token: 'access-token', refreshToken: 'refresh-token' })

  assert.equal(getAccessToken(), 'access-token')
  assert.equal(getRefreshToken(), 'refresh-token')

  clearAuthTokens()

  assert.equal(getAccessToken(), '')
  assert.equal(getRefreshToken(), '')
})

test('refreshes only one unauthenticated business request', () => {
  assert.equal(
    shouldRefreshAccessToken({
      status: 401,
      url: '/users',
      retry: false,
      hasRefreshToken: true,
    }),
    true,
  )
  assert.equal(
    shouldRefreshAccessToken({
      status: 401,
      url: '/users',
      retry: true,
      hasRefreshToken: true,
    }),
    false,
  )
  assert.equal(
    shouldRefreshAccessToken({
      status: 401,
      url: '/auth/refresh',
      retry: false,
      hasRefreshToken: true,
    }),
    false,
  )
  assert.equal(
    shouldRefreshAccessToken({
      status: 401,
      url: '/users',
      retry: false,
      hasRefreshToken: false,
    }),
    false,
  )
})

test('tenant, platform, and refresh requests all receive valid independent request IDs', () => {
  resetCorrelations()
  const tenantHeaders = {}
  const platformHeaders = {}
  const refreshHeaders = {}

  const tenantId = ensureRequestCorrelation(tenantHeaders, 'tenant')
  const platformId = ensureRequestCorrelation(platformHeaders, 'platform')
  const refreshId = ensureRequestCorrelation(refreshHeaders, 'refresh')

  assert.equal(isValidRequestId(tenantHeaders['X-Request-Id']), true)
  assert.equal(isValidRequestId(platformHeaders['X-Request-Id']), true)
  assert.equal(isValidRequestId(refreshHeaders['X-Request-Id']), true)
  assert.equal(tenantId, tenantHeaders['X-Request-Id'])
  assert.equal(platformId, platformHeaders['X-Request-Id'])
  assert.equal(refreshId, refreshHeaders['X-Request-Id'])
  assert.notEqual(tenantId, refreshId)
})

test('captures server request and W3C trace IDs while preserving business correlation on refresh retry', () => {
  resetCorrelations()
  const businessHeaders = { 'X-Request-Id': 'business.request:123' }
  ensureRequestCorrelation(businessHeaders, 'tenant')
  captureResponseCorrelation(
    {
      'x-request-id': 'business.request:123',
      traceparent: '00-0123456789abcdef0123456789abcdef-0123456789abcdef-01',
    },
    'tenant',
    businessHeaders['X-Request-Id'],
  )

  const refreshHeaders = {}
  ensureRequestCorrelation(refreshHeaders, 'refresh')
  captureResponseCorrelation(
    { 'x-request-id': 'refresh.request:456' },
    'refresh',
    refreshHeaders['X-Request-Id'],
  )

  const retryId = ensureRequestCorrelation(businessHeaders, 'tenant')
  assert.equal(retryId, 'business.request:123')
  assert.equal(getLastCorrelation('tenant').requestId, 'business.request:123')
  assert.equal(getLastCorrelation('tenant').traceId, '0123456789abcdef0123456789abcdef')
  assert.equal(getLastCorrelation('refresh').requestId, 'refresh.request:456')
  assert.equal(
    extractTraceId('00-0123456789abcdef0123456789abcdef-0123456789abcdef-01'),
    '0123456789abcdef0123456789abcdef',
  )
  assert.equal(extractTraceId('not-a-traceparent'), undefined)
  assert.equal(extractTraceId('ff-0123456789abcdef0123456789abcdef-0123456789abcdef-01'), undefined)
  assert.equal(extractTraceId('00-00000000000000000000000000000000-0123456789abcdef-01'), undefined)
  assert.equal(extractTraceId('00-0123456789abcdef0123456789abcdef-0000000000000000-01'), undefined)
})

test('request.ts wires tenant, platform, and refresh Axios interceptors to correlation', async () => {
  resetCorrelations()
  const { __requestObservabilityTesting } = await import('../api/request.ts')
  const { tenantInstance, platformInstance, refreshInstance } = __requestObservabilityTesting
  const seen = {}
  const makeAdapter = (scope, data) => async (config) => {
    const requestId = config.headers.get('X-Request-Id')
    seen[scope] = requestId
    return {
      data,
      status: 200,
      statusText: 'OK',
      headers: {
        'x-request-id': requestId,
        traceparent: '00-0123456789abcdef0123456789abcdef-0123456789abcdef-01',
      },
      config,
    }
  }
  tenantInstance.defaults.adapter = makeAdapter('tenant', { data: 'tenant-ok' })
  platformInstance.defaults.adapter = makeAdapter('platform', { data: 'platform-ok' })
  refreshInstance.defaults.adapter = makeAdapter('refresh', { data: { token: 'new', refreshToken: 'new-refresh' } })

  assert.equal(await tenantInstance.get('/test-tenant'), 'tenant-ok')
  assert.equal(await platformInstance.get('/test-platform'), 'platform-ok')
  await refreshInstance.get('/test-refresh')

  assert.equal(isValidRequestId(seen.tenant), true)
  assert.equal(isValidRequestId(seen.platform), true)
  assert.equal(isValidRequestId(seen.refresh), true)
  assert.notEqual(seen.tenant, seen.refresh)
  assert.equal(getLastCorrelation('tenant').traceId, '0123456789abcdef0123456789abcdef')
  assert.equal(getLastCorrelation('platform').traceId, '0123456789abcdef0123456789abcdef')
  assert.equal(getLastCorrelation('refresh').traceId, '0123456789abcdef0123456789abcdef')
})

test('request.ts preserves the business request ID through token refresh retry', async () => {
  resetCorrelations()
  globalThis.localStorage = createStorage()
  setAuthTokens({ token: 'expired', refreshToken: 'refresh-token' })
  const { __requestObservabilityTesting } = await import('../api/request.ts')
  const { tenantInstance, refreshInstance } = __requestObservabilityTesting
  const businessIds = []
  let refreshId

  refreshInstance.defaults.adapter = async (config) => {
    refreshId = config.headers.get('X-Request-Id')
    return {
      data: { data: { token: 'renewed', refreshToken: 'renewed-refresh' } },
      status: 200,
      statusText: 'OK',
      headers: { 'x-request-id': refreshId },
      config,
    }
  }
  tenantInstance.defaults.adapter = async (config) => {
    const requestId = config.headers.get('X-Request-Id')
    businessIds.push(requestId)
    if (businessIds.length === 1) {
      const response = {
        data: { message: 'expired' },
        status: 401,
        statusText: 'Unauthorized',
        headers: { 'x-request-id': requestId },
        config,
      }
      return Promise.reject({ config, response })
    }
    return {
      data: { data: 'retried-ok' },
      status: 200,
      statusText: 'OK',
      headers: { 'x-request-id': requestId },
      config,
    }
  }

  assert.equal(await tenantInstance.get('/business-operation'), 'retried-ok')
  assert.equal(businessIds.length, 2)
  assert.equal(businessIds[1], businessIds[0])
  assert.equal(isValidRequestId(refreshId), true)
  assert.notEqual(refreshId, businessIds[0])
  assert.equal(getLastCorrelation('tenant').requestId, businessIds[0])
  assert.equal(getLastCorrelation('refresh').requestId, refreshId)
})

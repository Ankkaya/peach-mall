import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createFrontendErrorSummary,
  resetFingerprintThrottle,
  shouldSendFingerprint,
  submitFrontendErrorSummary,
} from './error-summary.ts'

test('throttles identical fingerprints to one upload per minute per tab', () => {
  resetFingerprintThrottle()
  assert.equal(shouldSendFingerprint('same', 1_000), true)
  assert.equal(shouldSendFingerprint('same', 1_500), false)
  assert.equal(shouldSendFingerprint('same', 61_001), true)
  assert.equal(shouldSendFingerprint('different', 61_002), true)
})

test('creates only the backend FrontendErrorEventDto allowlist with SHA-256 fingerprint', async () => {
  const summary = await createFrontendErrorSummary(
    new Error('token=message-canary'),
    {
      route: '/users?code=route-canary&tab=profile',
      buildVersion: '2026.07.31+abc',
      browser: 'test-browser',
      requestId: 'request.id:123',
      traceId: '0123456789abcdef0123456789abcdef',
      occurredAt: '2026-07-31T12:00:00.000Z',
    },
  )

  assert.deepEqual(Object.keys(summary).sort(), [
    'browser',
    'buildVersion',
    'fingerprint',
    'message',
    'occurredAt',
    'requestId',
    'route',
    'stack',
    'traceId',
  ])
  assert.match(summary.fingerprint, /^[a-f0-9]{64}$/)
  assert.equal(summary.message.includes('message-canary'), false)
  assert.equal(summary.route.includes('route-canary'), false)
  assert.ok(new TextEncoder().encode(summary.stack).byteLength <= 16 * 1024)
})

test('submits tenant and platform summaries with the correct app and tenant headers', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    return { ok: true }
  }
  const event = {
    fingerprint: 'a'.repeat(64),
    message: 'safe',
    buildVersion: '1.0.0',
    occurredAt: '2026-07-31T12:00:00.000Z',
  }

  assert.equal(await submitFrontendErrorSummary(event, {
    apiBaseUrl: '/api',
    appId: 'tenant-admin',
    tenantId: '42',
    platform: false,
    fetchImpl,
  }), true)
  assert.equal(await submitFrontendErrorSummary(event, {
    apiBaseUrl: '/api',
    appId: 'platform-admin',
    tenantId: 'must-not-be-sent',
    platform: true,
    fetchImpl,
  }), true)

  assert.equal(calls[0].url, '/api/observability/frontend-errors')
  assert.equal(calls[0].init.headers['X-Observability-App-Id'], 'tenant-admin')
  assert.equal(calls[0].init.headers['x-tenant-id'], '42')
  assert.equal(calls[1].init.headers['X-Observability-App-Id'], 'platform-admin')
  assert.equal('x-tenant-id' in calls[1].init.headers, false)
  assert.equal('Authorization' in calls[0].init.headers, false)
})

test('summary submission fails silently and does not recurse', async () => {
  let calls = 0
  const result = await submitFrontendErrorSummary({ message: 'safe' }, {
    apiBaseUrl: '/api',
    appId: 'tenant-admin',
    platform: false,
    fetchImpl: async () => {
      calls += 1
      throw new Error('network failed')
    },
  })

  assert.equal(result, false)
  assert.equal(calls, 1)
})

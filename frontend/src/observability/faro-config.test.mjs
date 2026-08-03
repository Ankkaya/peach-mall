import assert from 'node:assert/strict'
import test from 'node:test'
import { initializeFaroSafely, resolveFrontendObservabilityPlan } from './faro-config.ts'

test('disables all frontend observability in basic mode', () => {
  assert.deepEqual(resolveFrontendObservabilityPlan({
    mode: 'basic',
    faroEnabled: 'true',
    faroUrl: '/collect/faro',
    currentOrigin: 'https://admin.example.com',
    allowedOrigins: [],
  }), {
    installErrorReporting: false,
    initializeFaro: false,
  })
})

test('keeps backend error summaries enabled in full mode when Faro is disabled or invalid', () => {
  for (const config of [
    { faroEnabled: 'false', faroUrl: '/faro' },
    { faroEnabled: 'true', faroUrl: 'https://not-allowed.example/faro' },
    { faroEnabled: 'true', faroUrl: '' },
  ]) {
    assert.deepEqual(resolveFrontendObservabilityPlan({
      ...config,
      mode: 'full',
      currentOrigin: 'https://admin.example.com',
      allowedOrigins: [],
    }), {
      installErrorReporting: true,
      initializeFaro: false,
    })
  }
})

test('initializes Faro only when explicitly enabled and transport origin is safe', () => {
  assert.deepEqual(resolveFrontendObservabilityPlan({
    mode: 'full',
    faroEnabled: 'true',
    faroUrl: '/collect/faro',
    currentOrigin: 'https://admin.example.com',
    allowedOrigins: [],
  }), {
    installErrorReporting: true,
    initializeFaro: true,
  })
})

test('contains synchronous Faro initialization failures without affecting application startup', () => {
  let attempts = 0
  const result = initializeFaroSafely(true, () => {
    attempts += 1
    throw new Error('broken transport')
  })
  assert.equal(result, undefined)
  assert.equal(attempts, 1)
  assert.equal(initializeFaroSafely(false, () => 'must-not-run'), undefined)
})

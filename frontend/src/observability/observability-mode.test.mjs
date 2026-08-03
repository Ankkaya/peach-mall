import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isFullObservabilityEnabled,
  isObservabilityPathAvailable,
  parseObservabilityMode,
} from './observability-mode.ts'

test('defaults to basic and accepts the two supported observability modes', () => {
  assert.equal(parseObservabilityMode(undefined), 'basic')
  assert.equal(parseObservabilityMode(' basic '), 'basic')
  assert.equal(parseObservabilityMode('FULL'), 'full')
})

test('rejects unsupported observability modes', () => {
  assert.throws(() => parseObservabilityMode('enabled'), /VITE_OBSERVABILITY_MODE/)
})

test('reports whether full observability is enabled from an explicit mode', () => {
  assert.equal(isFullObservabilityEnabled('full'), true)
  assert.equal(isFullObservabilityEnabled('basic'), false)
})

test('keeps audit paths available while hiding advanced log paths in basic mode', () => {
  assert.equal(isObservabilityPathAvailable('/system/logs', 'basic'), true)
  assert.equal(isObservabilityPathAvailable('/system/logs/operations', 'basic'), true)
  assert.equal(isObservabilityPathAvailable('/system/logs/logins', 'basic'), true)
  assert.equal(isObservabilityPathAvailable('/system/logs/errors', 'basic'), false)
  assert.equal(isObservabilityPathAvailable('/platform/logs/operations', 'basic'), true)
  assert.equal(isObservabilityPathAvailable('/platform/logs/archives', 'basic'), false)
  assert.equal(isObservabilityPathAvailable('/system/logs/errors', 'full'), true)
  assert.equal(isObservabilityPathAvailable('/system/users', 'basic'), true)
})

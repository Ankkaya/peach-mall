import assert from 'node:assert/strict'
import test from 'node:test'
import { hasSystemLogPermission } from './system-log-permissions.ts'

const legacyOnly = new Set(['system:log:view'])

test('maps the legacy log permission to read-only observability permissions', () => {
  for (const permission of [
    'system:observability:overview',
    'system:audit:view',
    'system:login-log:view',
    'system:access-log:view',
    'system:error-log:view',
    'system:job-log:view',
    'system:alert:view',
    'system:log-archive:view',
  ]) {
    assert.equal(hasSystemLogPermission(legacyOnly, permission), true)
  }
})

test('never upgrades the legacy permission to managed actions', () => {
  for (const permission of [
    'system:error-log:process',
    'system:alert:ack',
    'system:audit:export',
    'system:login-log:export',
    'system:log-export',
    'system:log-archive:manage',
  ]) {
    assert.equal(hasSystemLogPermission(legacyOnly, permission), false)
  }
})

test('supports explicit granular permissions without cross-granting', () => {
  const granted = new Set(['system:error-log:view', 'system:error-log:process'])
  assert.equal(hasSystemLogPermission(granted, 'system:error-log:view'), true)
  assert.equal(hasSystemLogPermission(granted, 'system:error-log:process'), true)
  assert.equal(hasSystemLogPermission(granted, 'system:alert:ack'), false)
})


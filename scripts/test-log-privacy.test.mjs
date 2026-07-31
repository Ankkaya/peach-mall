import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PRIVACY_SCENARIOS,
  PRIVACY_SOURCES,
  REQUIRED_PRIVACY_ASSETS,
  containsCanary,
  replaceCanaryTemplate,
  validatePrivacyManifest,
  validatePrivacyStatic,
} from './test-log-privacy.mjs';

test('privacy manifest covers every required action and storage surface', () => {
  assert.deepEqual(PRIVACY_SCENARIOS, [
    'login', 'refresh', 'password-reset', 'upload', 'validation-error',
    'unknown-error', 'frontend', 'queue-retry', 'archive', 'export',
  ]);
  assert.deepEqual(PRIVACY_SOURCES, [
    'postgresql', 'redis', 'stdout', 'loki', 'tempo', 'minio',
  ]);
});

test('canary replacement and detection stay in memory', () => {
  const canary = 'private-test-value';
  const replaced = replaceCanaryTemplate({ password: '{{CANARY}}', nested: ['ok'] }, canary);
  assert.deepEqual(replaced, { password: canary, nested: ['ok'] });
  assert.equal(containsCanary(JSON.stringify(replaced), canary), true);
  assert.equal(containsCanary('[REDACTED]', canary), false);
});

test('manifest validation fails closed on incomplete scenario and scanner coverage', () => {
  assert.throws(() => validatePrivacyManifest(
    [{ name: 'login', request: { path: '/api/auth/login' } }],
    [{ name: 'postgresql', command: ['psql'] }],
  ), /missing/i);
});

test('every runtime scenario must carry both secret canary and non-secret run ID', () => {
  const scenarios = PRIVACY_SCENARIOS.map((name) => ({
    name,
    request: { path: `/api/${name}`, body: { password: '{{CANARY}}' } },
  }));
  const scanners = PRIVACY_SOURCES.map((name) => ({ name, command: ['scanner'] }));
  assert.throws(() => validatePrivacyManifest(scenarios, scanners), /run ID/i);
});

test('static privacy validation fails when an implementation or test asset is absent', () => {
  const complete = new Set(REQUIRED_PRIVACY_ASSETS);
  assert.doesNotThrow(() => validatePrivacyStatic({
    files: complete, scenarios: PRIVACY_SCENARIOS, sources: PRIVACY_SOURCES,
  }));
  complete.delete('frontend/src/observability/privacy.ts');
  assert.throws(() => validatePrivacyStatic({
    files: complete, scenarios: PRIVACY_SCENARIOS, sources: PRIVACY_SOURCES,
  }), /missing/i);
  assert.throws(() => validatePrivacyStatic({
    files: new Set(REQUIRED_PRIVACY_ASSETS), scenarios: ['login'], sources: PRIVACY_SOURCES,
  }), /missing/i);
});

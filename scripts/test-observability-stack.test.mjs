import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  REQUIRED_CORRELATION_SURFACES,
  REQUIRED_HEALTH_PROBES,
  REQUIRED_PROMETHEUS_JOBS,
  REQUIRED_STACK_SERVICES,
  parseRuntimeMode,
  validatePrometheusTargets,
  validateStaticStack,
} from './test-observability-stack.mjs';

test('stack acceptance contract names every service and correlation surface', () => {
  assert.deepEqual(REQUIRED_STACK_SERVICES, [
    'backend', 'grafana', 'alloy', 'loki', 'tempo', 'prometheus',
    'postgres-exporter', 'redis-exporter', 'node-exporter', 'cadvisor',
  ]);
  assert.deepEqual(REQUIRED_CORRELATION_SURFACES, [
    'response-header', 'access-log', 'error-log', 'structured-log', 'trace', 'frontend-aggregate',
  ]);
  assert.deepEqual(REQUIRED_HEALTH_PROBES, [
    'grafana', 'loki', 'tempo', 'prometheus', 'alloy', 'prometheus-targets',
  ]);
  assert.deepEqual(REQUIRED_PROMETHEUS_JOBS, [
    'prometheus', 'backend', 'alloy', 'postgres', 'redis', 'minio', 'node', 'cadvisor',
  ]);
});

test('runtime is optional unless explicitly required', () => {
  assert.deepEqual(parseRuntimeMode([]), { requireRuntime: false });
  assert.deepEqual(parseRuntimeMode(['--require-runtime']), { requireRuntime: true });
  assert.throws(() => parseRuntimeMode(['--unknown']), /unknown argument/i);
});

test('static stack validation rejects missing acceptance assets', () => {
  assert.throws(() => validateStaticStack({
    compose: 'services:\n  backend:\n',
    files: new Set(),
    rootPackage: { scripts: {} },
  }), /missing/i);
});

test('Prometheus target validation requires every application and exporter job to be up', () => {
  const activeTargets = REQUIRED_PROMETHEUS_JOBS.map((job) => ({ labels: { job }, health: 'up' }));
  assert.doesNotThrow(() => validatePrometheusTargets({ data: { activeTargets } }));
  activeTargets.find((target) => target.labels.job === 'postgres').health = 'down';
  assert.throws(() => validatePrometheusTargets({ data: { activeTargets } }), /postgres/);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadRuntimeReadiness, parseLoadMode } from './run-observability-load.mjs';

test('load wrapper requires k6 and paired runtime targets', () => {
  assert.equal(loadRuntimeReadiness({ hasK6: false, env: {} }).ready, false);
  assert.equal(loadRuntimeReadiness({
    hasK6: true,
    env: {
      OBSERVABILITY_BASELINE_URL: 'http://baseline.test',
      OBSERVABILITY_ENABLED_URL: 'http://enabled.test',
      OBSERVABILITY_AUDIT_STATUS_URL: 'http://enabled.test/status',
    },
  }).ready, true);
});

test('load wrapper exposes a hard runtime requirement', () => {
  assert.deepEqual(parseLoadMode([]), { requireRuntime: false });
  assert.deepEqual(parseLoadMode(['--require-runtime']), { requireRuntime: true });
});

test('k6 plan compares paired targets and enforces latency, durability, and lag thresholds', () => {
  const source = readFileSync(new URL('./load/observability-smoke.js', import.meta.url), 'utf8');
  assert.match(source, /OBSERVABILITY_BASELINE_URL/);
  assert.match(source, /OBSERVABILITY_ENABLED_URL/);
  assert.match(source, /100000 \/ \(24 \* 60 \* 60\)/);
  assert.match(source, /OBSERVABILITY_STEADY_RPS \|\| 2/);
  assert.match(source, /OBSERVABILITY_BURST_RPS \|\| 50/);
  assert.match(source, /observability_overhead_ms: \['p\(95\)<10'\]/);
  assert.match(source, /missingAuditCount === 0/);
  assert.match(source, /queueLagSeconds\) <= 30/);
});

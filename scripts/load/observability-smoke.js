import http from 'k6/http';
import exec from 'k6/execution';
import { check, fail } from 'k6';
import { Trend } from 'k6/metrics';

const overhead = new Trend('observability_overhead_ms', true);
const baselineUrl = required('OBSERVABILITY_BASELINE_URL').replace(/\/$/, '');
const enabledUrl = required('OBSERVABILITY_ENABLED_URL').replace(/\/$/, '');
const statusUrl = required('OBSERVABILITY_AUDIT_STATUS_URL');
const getPath = __ENV.OBSERVABILITY_LOAD_GET_PATH || '/api/health';
const mutationPath = __ENV.OBSERVABILITY_LOAD_MUTATION_PATH || '/api/observability/load-probe';
const dailyEquivalentRps = 100000 / (24 * 60 * 60);
const steadyRate = Math.max(Number(__ENV.OBSERVABILITY_STEADY_RPS || 2), dailyEquivalentRps);
const burstRate = Number(__ENV.OBSERVABILITY_BURST_RPS || 50);

export const options = {
  discardResponseBodies: false,
  scenarios: {
    daily_equivalent: {
      executor: 'constant-arrival-rate', exec: 'pairedRequest',
      rate: steadyRate, timeUnit: '1s', duration: __ENV.OBSERVABILITY_STEADY_DURATION || '30s',
      preAllocatedVUs: 10, maxVUs: 50,
    },
    burst_50_rps: {
      executor: 'constant-arrival-rate', exec: 'pairedRequest', startTime: '32s',
      rate: burstRate, timeUnit: '1s', duration: __ENV.OBSERVABILITY_BURST_DURATION || '10s',
      preAllocatedVUs: 60, maxVUs: 120,
    },
  },
  thresholds: {
    observability_overhead_ms: ['p(95)<10'],
    http_req_failed: ['rate<0.01'],
  },
};

export function setup() {
  return { runId: `observability-load-${Date.now()}` };
}

export function pairedRequest(data) {
  const isMutation = exec.scenario.iterationInTest % 5 === 0;
  const path = isMutation ? mutationPath : getPath;
  const requestId = `${data.runId}-${exec.vu.idInTest}-${exec.scenario.iterationInTest}`;
  const params = {
    headers: {
      'content-type': 'application/json',
      'x-request-id': requestId,
      ...(__ENV.OBSERVABILITY_LOAD_AUTH_TOKEN
        ? { authorization: `Bearer ${__ENV.OBSERVABILITY_LOAD_AUTH_TOKEN}` } : {}),
    },
    tags: { operation: isMutation ? 'mutation' : 'read' },
  };
  const body = isMutation ? JSON.stringify({ runId: data.runId, requestId }) : null;
  const baseline = http.request(isMutation ? 'POST' : 'GET', `${baselineUrl}${path}`, body, params);
  const enabled = http.request(isMutation ? 'POST' : 'GET', `${enabledUrl}${path}`, body, params);
  overhead.add(Math.max(0, enabled.timings.duration - baseline.timings.duration), {
    operation: isMutation ? 'mutation' : 'read',
  });
  check(baseline, { 'baseline accepted': (response) => response.status >= 200 && response.status < 400 });
  check(enabled, { 'enabled accepted': (response) => response.status >= 200 && response.status < 400 });
}

export function teardown(data) {
  const separator = statusUrl.includes('?') ? '&' : '?';
  const response = http.get(`${statusUrl}${separator}runId=${encodeURIComponent(data.runId)}`, {
    headers: __ENV.OBSERVABILITY_LOAD_AUTH_TOKEN
      ? { authorization: `Bearer ${__ENV.OBSERVABILITY_LOAD_AUTH_TOKEN}` } : {},
  });
  let status;
  try { status = response.json(); } catch { status = {}; }
  const accepted = check(response, {
    'audit status available': (item) => item.status === 200,
    'audit events are not missing': () => status.missingAuditCount === 0,
    'audit queue lag is at most 30 seconds': () => Number(status.queueLagSeconds) <= 30,
  });
  if (!accepted) fail('Audit delivery or queue-lag acceptance failed.');
}

function required(name) {
  if (!__ENV[name]) throw new Error(`${name} is required`);
  return __ENV[name];
}

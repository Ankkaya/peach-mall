import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const REQUIRED_CORE_SERVICES = Object.freeze([
  'backend', 'db', 'frontend', 'minio', 'redis',
]);
export const REQUIRED_OBSERVABILITY_SERVICES = Object.freeze([
  'grafana', 'alloy', 'loki', 'tempo', 'prometheus', 'postgres-exporter',
  'redis-exporter', 'node-exporter', 'cadvisor',
]);
export const REQUIRED_STACK_SERVICES = Object.freeze([
  ...REQUIRED_CORE_SERVICES, ...REQUIRED_OBSERVABILITY_SERVICES,
]);
export const REQUIRED_CORRELATION_SURFACES = Object.freeze([
  'response-header', 'access-log', 'error-log', 'structured-log', 'trace', 'frontend-aggregate',
]);
export const REQUIRED_HEALTH_PROBES = Object.freeze([
  'grafana', 'loki', 'tempo', 'prometheus', 'alloy', 'prometheus-targets',
]);
export const REQUIRED_PROMETHEUS_JOBS = Object.freeze([
  'prometheus', 'backend', 'alloy', 'postgres', 'redis', 'minio', 'node', 'cadvisor',
]);
const REQUIRED_FILES = Object.freeze([
  'observability/alloy/config.alloy',
  'observability/loki/config.yaml',
  'observability/tempo/config.yaml',
  'observability/prometheus/prometheus.yml',
  'observability/grafana/provisioning/datasources/datasources.yml',
  'backend/test/observability.e2e-spec.ts',
  'backend/test/audit-failure.integration.spec.ts',
  'backend/test/log-archive.integration.spec.ts',
  'scripts/load/observability-smoke.js',
]);

export function parseRuntimeMode(args) {
  for (const arg of args) {
    if (arg !== '--require-runtime') throw new Error(`Unknown argument: ${arg}`);
  }
  return { requireRuntime: args.includes('--require-runtime') };
}

export function validateStaticStack({ coreCompose, observabilityCompose, files, rootPackage }) {
  const missingCoreServices = REQUIRED_CORE_SERVICES.filter((name) =>
    !new RegExp(`^  ${escapeRegex(name)}:`, 'm').test(coreCompose));
  const unexpectedCoreServices = REQUIRED_OBSERVABILITY_SERVICES.filter((name) =>
    new RegExp(`^  ${escapeRegex(name)}:`, 'm').test(coreCompose));
  const missingObservabilityServices = REQUIRED_OBSERVABILITY_SERVICES.filter((name) =>
    !new RegExp(`^  ${escapeRegex(name)}:`, 'm').test(observabilityCompose));
  const missingFiles = REQUIRED_FILES.filter((name) => !files.has(name));
  const requiredScripts = ['test:observability', 'test:privacy', 'test:load:observability'];
  const missingScripts = requiredScripts.filter((name) => !rootPackage?.scripts?.[name]);
  if (missingCoreServices.length || unexpectedCoreServices.length || missingObservabilityServices.length || missingFiles.length || missingScripts.length) {
    throw new Error('Missing observability acceptance services, files, or root scripts.');
  }
}

export function validatePrometheusTargets(payload) {
  const targets = Array.isArray(payload?.data?.activeTargets) ? payload.data.activeTargets : [];
  for (const job of REQUIRED_PROMETHEUS_JOBS) {
    const target = targets.find((item) => item?.labels?.job === job);
    if (!target || String(target.health).toLowerCase() !== 'up') {
      throw new Error(`Prometheus target is not healthy: ${job}`);
    }
  }
}

async function executeProbe(probe, replacements) {
  if (Array.isArray(probe.command) && probe.command.length > 0) {
    const [command, ...args] = probe.command.map((item) => replaceTokens(String(item), replacements));
    const result = spawnSync(command, args, {
      cwd: resolve(import.meta.dirname, '..'), encoding: 'utf8', timeout: 15_000,
      env: { ...process.env, OBSERVABILITY_ACCEPTANCE_REQUEST_ID: replacements.REQUEST_ID },
    });
    if (result.status !== 0 || result.error) throw new Error(`Correlation probe failed: ${probe.name}`);
    return `${result.stdout || ''}${result.stderr || ''}`;
  }
  if (typeof probe.url === 'string') {
    const response = await fetch(replaceTokens(probe.url, replacements), {
      headers: replaceObjectTokens(probe.headers || {}, replacements),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Correlation probe failed: ${probe.name}`);
    return response.text();
  }
  throw new Error(`Correlation probe has no command or URL: ${probe.name}`);
}

async function runRuntimeCorrelation() {
  const projectRoot = resolve(import.meta.dirname, '..');
  const baseUrl = requiredEnv('OBSERVABILITY_BASE_URL').replace(/\/$/, '');
  const probePath = requiredEnv('OBSERVABILITY_CORRELATION_PROBE_PATH');
  const scannerFile = requiredEnv('OBSERVABILITY_CORRELATION_SCANNERS_FILE');
  const requestId = `acceptance-${Date.now().toString(36)}`;
  const traceId = '0123456789abcdef0123456789abcdef';
  const response = await fetch(new URL(probePath, `${baseUrl}/`), {
    headers: {
      'X-Request-Id': requestId,
      traceparent: `00-${traceId}-0123456789abcdef-01`,
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status < 500 || response.headers.get('x-request-id') !== requestId) {
    throw new Error('Runtime correlation request did not return the expected controlled failure and request ID.');
  }
  const frontendPath = process.env.OBSERVABILITY_FRONTEND_SUMMARY_PATH
    || '/api/observability/frontend-errors';
  const frontendEvent = {
    fingerprint: createHash('sha256').update(requestId).digest('hex'),
    message: 'Acceptance frontend summary',
    route: '/acceptance/correlation',
    buildVersion: requiredEnv('OBSERVABILITY_FRONTEND_BUILD'),
    requestId,
    traceId,
    occurredAt: new Date().toISOString(),
  };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const frontendResponse = await fetch(new URL(frontendPath, `${baseUrl}/`), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: requiredEnv('OBSERVABILITY_FRONTEND_ORIGIN'),
        'x-observability-app-id': requiredEnv('OBSERVABILITY_FRONTEND_APP_ID'),
      },
      body: JSON.stringify(frontendEvent),
      signal: AbortSignal.timeout(10_000),
    });
    if (!frontendResponse.ok) throw new Error('Frontend aggregation acceptance request failed.');
  }
  const probes = JSON.parse(readFileSync(resolve(projectRoot, scannerFile), 'utf8'));
  const names = new Set(probes.map((probe) => probe.name));
  for (const surface of REQUIRED_CORRELATION_SURFACES.slice(1)) {
    if (!names.has(surface)) throw new Error(`Missing runtime correlation probe: ${surface}`);
  }
  for (const probe of probes) {
    const output = await executeProbe(probe, { REQUEST_ID: requestId, TRACE_ID: traceId });
    if (!output.includes(requestId)) throw new Error(`Correlation value absent from probe: ${probe.name}`);
    if (probe.name === 'trace' && !output.includes(traceId)) {
      throw new Error('Trace correlation probe did not contain the trace ID.');
    }
    if (probe.name === 'frontend-aggregate') {
      let aggregate;
      try { aggregate = JSON.parse(output); } catch { aggregate = {}; }
      if (Number(aggregate.occurrenceCount) < 2) {
        throw new Error('Frontend aggregation probe did not confirm an incremented count.');
      }
    }
  }
}

async function runRuntimeStackHealth() {
  const projectRoot = resolve(import.meta.dirname, '..');
  const probeFile = requiredEnv('OBSERVABILITY_STACK_HEALTH_PROBES_FILE');
  const probes = JSON.parse(readFileSync(resolve(projectRoot, probeFile), 'utf8'));
  const names = new Set(probes.map((probe) => probe.name));
  for (const name of REQUIRED_HEALTH_PROBES) {
    if (!names.has(name)) throw new Error(`Missing runtime stack health probe: ${name}`);
  }
  for (const probe of probes) {
    const output = await executeProbe(probe, {});
    if (probe.name !== 'prometheus-targets') continue;
    let payload;
    try { payload = JSON.parse(output); } catch { payload = {}; }
    validatePrometheusTargets(payload);
  }
}

export async function main(args = process.argv.slice(2)) {
  const { requireRuntime } = parseRuntimeMode(args);
  const projectRoot = resolve(import.meta.dirname, '..');
  const coreCompose = readFileSync(resolve(projectRoot, 'docker-compose.yaml'), 'utf8');
  const observabilityCompose = readFileSync(resolve(projectRoot, 'docker-compose.observability.yaml'), 'utf8');
  const rootPackage = JSON.parse(readFileSync(resolve(projectRoot, 'package.json'), 'utf8'));
  const files = new Set(REQUIRED_FILES.filter((name) => {
    try { readFileSync(resolve(projectRoot, name)); return true; } catch { return false; }
  }));
  validateStaticStack({ coreCompose, observabilityCompose, files, rootPackage });

  const runtimeEnabled = process.env.OBSERVABILITY_RUNTIME_TESTS === 'true';
  if (!runtimeEnabled) {
    if (requireRuntime) {
      throw new Error('Runtime checks required: set OBSERVABILITY_RUNTIME_TESTS=true and runtime probe variables.');
    }
    process.stdout.write('Observability static checks passed; runtime correlation checks SKIPPED (runtime disabled).\n');
    return;
  }
  await runRuntimeStackHealth();
  await runRuntimeCorrelation();
  process.stdout.write('Observability static and runtime correlation checks passed.\n');
}

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required runtime variable: ${name}`);
  return value;
}

function replaceTokens(value, replacements) {
  return value.replace(/\{\{([A-Z_]+)\}\}/g, (_match, name) => replacements[name] || '');
}

function replaceObjectTokens(value, replacements) {
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaceTokens(String(item), replacements)]));
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : 'Observability acceptance failed.'}\n`);
    process.exitCode = 1;
  });
}

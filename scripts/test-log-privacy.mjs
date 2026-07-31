import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const PRIVACY_SCENARIOS = Object.freeze([
  'login', 'refresh', 'password-reset', 'upload', 'validation-error',
  'unknown-error', 'frontend', 'queue-retry', 'archive', 'export',
]);
export const PRIVACY_SOURCES = Object.freeze([
  'postgresql', 'redis', 'stdout', 'loki', 'tempo', 'minio',
]);
export const REQUIRED_PRIVACY_ASSETS = Object.freeze([
  'backend/src/common/observability/sensitive-data-sanitizer.ts',
  'frontend/src/observability/privacy.ts',
  'frontend/src/observability/error-summary.ts',
  'backend/src/domains/system-logs/log-archive.service.ts',
  'backend/src/domains/system-logs/log-export.service.ts',
  'backend/test/audit-failure.integration.spec.ts',
  'backend/test/log-archive.integration.spec.ts',
  'scripts/test-log-privacy.test.mjs',
]);

export function validatePrivacyStatic({ files, scenarios, sources }) {
  const missingFiles = REQUIRED_PRIVACY_ASSETS.filter((name) => !files.has(name));
  const scenarioSet = new Set(scenarios);
  const sourceSet = new Set(sources);
  const scenariosComplete = scenarioSet.size === PRIVACY_SCENARIOS.length
    && PRIVACY_SCENARIOS.every((name) => scenarioSet.has(name));
  const sourcesComplete = sourceSet.size === PRIVACY_SOURCES.length
    && PRIVACY_SOURCES.every((name) => sourceSet.has(name));
  if (missingFiles.length || !scenariosComplete || !sourcesComplete) {
    throw new Error('Missing privacy implementation assets, scenarios, or scan sources.');
  }
}

export function replaceCanaryTemplate(value, canary, runId = '') {
  if (typeof value === 'string') {
    return value.replaceAll('{{CANARY}}', canary).replaceAll('{{RUN_ID}}', runId);
  }
  if (Array.isArray(value)) return value.map((item) => replaceCanaryTemplate(item, canary, runId));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key, replaceCanaryTemplate(item, canary, runId),
    ]));
  }
  return value;
}

export function containsCanary(value, canary) {
  return typeof value === 'string' && value.includes(canary);
}

export function validatePrivacyManifest(scenarios, scanners) {
  const scenarioNames = new Set(scenarios.map((item) => item.name));
  const scannerNames = new Set(scanners.map((item) => item.name));
  const missingScenarios = PRIVACY_SCENARIOS.filter((name) => !scenarioNames.has(name));
  const missingScanners = PRIVACY_SOURCES.filter((name) => !scannerNames.has(name));
  if (missingScenarios.length || missingScanners.length) {
    throw new Error('Missing required privacy scenarios or scan sources.');
  }
  for (const scenario of scenarios) {
    const requestTemplate = JSON.stringify(scenario.request);
    if (!scenario.request?.path
      || !requestTemplate.includes('{{CANARY}}')
      || !requestTemplate.includes('{{RUN_ID}}')) {
      throw new Error(`Privacy scenario is missing canary or run ID request templates: ${scenario.name}`);
    }
  }
}

async function exerciseScenario(baseUrl, scenario, canary, runId) {
  const request = replaceCanaryTemplate(scenario.request, canary, runId);
  const response = await fetch(new URL(request.path, `${baseUrl}/`), {
    method: request.method || 'POST',
    headers: { 'content-type': 'application/json', ...(request.headers || {}) },
    body: request.body === undefined ? undefined : JSON.stringify(request.body),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => { throw new Error(`Privacy scenario request failed: ${scenario.name}`); });
  const expected = Array.isArray(scenario.expectedStatuses) ? scenario.expectedStatuses : [];
  if (expected.length > 0 && !expected.includes(response.status)) {
    throw new Error(`Privacy scenario returned an unexpected status: ${scenario.name}`);
  }
  const body = await response.text();
  if (hasAnyCanaryRepresentation(body, canary)) {
    throw new Error(`Privacy canary was echoed by scenario: ${scenario.name}`);
  }
}

async function scanSource(scanner, runId) {
  if (Array.isArray(scanner.command) && scanner.command.length > 0) {
    const [command, ...args] = scanner.command.map((item) => String(item).replaceAll('{{RUN_ID}}', runId));
    const result = spawnSync(command, args, {
      cwd: resolve(import.meta.dirname, '..'), encoding: 'utf8', timeout: 30_000,
      env: { ...process.env, OBSERVABILITY_PRIVACY_RUN_ID: runId },
      maxBuffer: 16 * 1024 * 1024,
    });
    if (result.status !== 0 || result.error) throw new Error(`Privacy scan source failed: ${scanner.name}`);
    return `${result.stdout || ''}${result.stderr || ''}`;
  }
  if (typeof scanner.url === 'string') {
    const response = await fetch(scanner.url.replaceAll('{{RUN_ID}}', runId), {
      headers: scanner.headers || {}, signal: AbortSignal.timeout(15_000),
    }).catch(() => { throw new Error(`Privacy scan source failed: ${scanner.name}`); });
    if (!response.ok) throw new Error(`Privacy scan source failed: ${scanner.name}`);
    return response.text();
  }
  throw new Error(`Privacy scan source has no command or URL: ${scanner.name}`);
}

export async function main(args = process.argv.slice(2)) {
  const unknown = args.filter((arg) => arg !== '--require-runtime');
  if (unknown.length) throw new Error(`Unknown argument: ${unknown[0]}`);
  const requireRuntime = args.includes('--require-runtime');
  const projectRoot = resolve(import.meta.dirname, '..');
  const files = new Set(REQUIRED_PRIVACY_ASSETS.filter((name) => {
    try { readFileSync(resolve(projectRoot, name)); return true; } catch { return false; }
  }));
  validatePrivacyStatic({ files, scenarios: PRIVACY_SCENARIOS, sources: PRIVACY_SOURCES });
  const runtimeEnabled = process.env.OBSERVABILITY_RUNTIME_TESTS === 'true';
  if (!runtimeEnabled) {
    if (requireRuntime) {
      throw new Error('Runtime privacy checks required: set OBSERVABILITY_RUNTIME_TESTS=true and manifest variables.');
    }
    process.stdout.write('Privacy static checks passed; runtime canary scan SKIPPED (runtime disabled).\n');
    return;
  }

  const scenarioFile = requiredEnv('OBSERVABILITY_PRIVACY_SCENARIOS_FILE');
  const scannerFile = requiredEnv('OBSERVABILITY_PRIVACY_SCANNERS_FILE');
  const baseUrl = requiredEnv('OBSERVABILITY_BASE_URL').replace(/\/$/, '');
  const scenarios = JSON.parse(readFileSync(resolve(projectRoot, scenarioFile), 'utf8'));
  const scanners = JSON.parse(readFileSync(resolve(projectRoot, scannerFile), 'utf8'));
  validatePrivacyManifest(scenarios, scanners);
  const canary = `privacy-${randomBytes(32).toString('hex')}`;
  const runId = `privacy-run-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;

  for (const scenario of scenarios) await exerciseScenario(baseUrl, scenario, canary, runId);
  const settleMs = Math.min(60_000, positiveInteger(process.env.OBSERVABILITY_PRIVACY_SETTLE_MS, 5_000));
  await new Promise((resolveWait) => setTimeout(resolveWait, settleMs));
  for (const scanner of scanners) {
    const output = await scanSource(scanner, runId);
    if (hasAnyCanaryRepresentation(output, canary)) {
      throw new Error(`Privacy canary detected in source: ${scanner.name}`);
    }
  }
  process.stdout.write('Privacy canary scenarios and all configured storage scans passed.\n');
}

function hasAnyCanaryRepresentation(value, canary) {
  return [canary, encodeURIComponent(canary), Buffer.from(canary).toString('base64')]
    .some((candidate) => containsCanary(value, candidate));
}

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required runtime variable: ${name}`);
  return value;
}

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : 'Privacy acceptance failed.'}\n`);
    process.exitCode = 1;
  });
}

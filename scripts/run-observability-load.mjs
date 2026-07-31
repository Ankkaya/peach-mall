import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const REQUIRED_ENV = Object.freeze([
  'OBSERVABILITY_BASELINE_URL',
  'OBSERVABILITY_ENABLED_URL',
  'OBSERVABILITY_AUDIT_STATUS_URL',
]);

export function parseLoadMode(args) {
  for (const arg of args) {
    if (arg !== '--require-runtime') throw new Error(`Unknown argument: ${arg}`);
  }
  return { requireRuntime: args.includes('--require-runtime') };
}

export function loadRuntimeReadiness({ hasK6, env }) {
  const missing = REQUIRED_ENV.filter((name) => !env[name]);
  return { ready: hasK6 && missing.length === 0, missing, hasK6 };
}

export function main(args = process.argv.slice(2)) {
  const { requireRuntime } = parseLoadMode(args);
  const hasK6 = spawnSync('k6', ['version'], { encoding: 'utf8', timeout: 5_000 }).status === 0;
  const readiness = loadRuntimeReadiness({ hasK6, env: process.env });
  if (!readiness.ready) {
    if (requireRuntime) {
      throw new Error('k6 runtime and baseline/enabled/audit-status targets are required.');
    }
    process.stdout.write('k6 observability load smoke SKIPPED (runtime or paired targets unavailable).\n');
    return;
  }
  const result = spawnSync('k6', ['run', resolve(import.meta.dirname, 'load/observability-smoke.js')], {
    cwd: resolve(import.meta.dirname, '..'), env: process.env, stdio: 'inherit', timeout: 15 * 60_000,
  });
  if (result.status !== 0 || result.error) throw new Error('k6 observability load smoke failed.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : 'Load acceptance failed.'}\n`);
    process.exitCode = 1;
  }
}

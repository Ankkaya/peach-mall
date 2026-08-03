export type ObservabilityMode = 'basic' | 'full';

type Environment = Record<string, string | undefined>;

export function parseObservabilityMode(value: string | undefined): ObservabilityMode {
  const normalized = value?.trim().toLowerCase() || 'basic';
  if (normalized === 'basic' || normalized === 'full') return normalized;
  throw new Error('OBSERVABILITY_MODE 必须是 basic 或 full');
}

export function getObservabilityMode(env: Environment = process.env): ObservabilityMode {
  return parseObservabilityMode(env.OBSERVABILITY_MODE);
}

export function isFullObservabilityMode(env: Environment = process.env): boolean {
  return getObservabilityMode(env) === 'full';
}

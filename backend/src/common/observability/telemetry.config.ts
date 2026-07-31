export const TELEMETRY_DEFAULTS = {
  exportTimeoutMillis: 5_000,
  scheduledDelayMillis: 2_000,
  maxQueueSize: 2_048,
  maxExportBatchSize: 512,
} as const;

export type TelemetrySignal = 'traces' | 'metrics' | 'logs';

type Environment = Record<string, string | undefined>;

export function isTelemetryEnabled(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === 'true';
}

export function buildResourceAttributes(env: Environment): Record<string, string> {
  return {
    'service.name': env.OTEL_SERVICE_NAME || env.APPLICATION_NAME || 'platform-template-backend',
    'service.version': env.APP_VERSION || env.npm_package_version || 'unknown',
    'service.instance.id': env.INSTANCE_ID || env.HOSTNAME || 'local',
    'deployment.environment': env.NODE_ENV || 'development',
  };
}

export function buildOtlpSignalEndpoint(
  endpoint: string,
  signal: TelemetrySignal,
): string {
  const normalized = endpoint.trim().replace(/\/+$/, '');
  const signalSuffix = `/v1/${signal}`;

  if (normalized.endsWith(signalSuffix)) {
    return normalized;
  }

  if (/\/v1\/(?:traces|metrics|logs)$/.test(normalized)) {
    return normalized.replace(/\/v1\/(?:traces|metrics|logs)$/, signalSuffix);
  }

  return `${normalized}${signalSuffix}`;
}

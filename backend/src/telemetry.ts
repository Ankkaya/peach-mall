import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import {
  logs,
  metrics,
  NodeSDK,
  resources,
  tracing,
} from '@opentelemetry/sdk-node';
import {
  buildOtlpSignalEndpoint,
  buildResourceAttributes,
  isTelemetryEnabled,
  TELEMETRY_DEFAULTS,
} from './common/observability/telemetry.config';
import { isFullObservabilityMode } from './common/observability/observability-mode';

type Environment = Record<string, string | undefined>;

interface TelemetrySdk {
  start(): void;
  shutdown(): Promise<void>;
}

export interface TelemetryRuntime {
  readonly enabled: boolean;
  shutdown(): Promise<void>;
}

export type TelemetrySdkFactory = (env: Environment) => TelemetrySdk;

const INSTRUMENTATION_ALLOWLIST = new Set([
  '@opentelemetry/instrumentation-http',
  '@opentelemetry/instrumentation-express',
  '@opentelemetry/instrumentation-pg',
  '@opentelemetry/instrumentation-redis',
  '@opentelemetry/instrumentation-ioredis',
  '@opentelemetry/instrumentation-runtime-node',
]);

function createOpenTelemetrySdk(env: Environment): TelemetrySdk {
  const endpoint = env.OTEL_EXPORTER_OTLP_ENDPOINT || 'http://localhost:4318';
  const exporterOptions = { timeoutMillis: TELEMETRY_DEFAULTS.exportTimeoutMillis };
  const traceExporter = new OTLPTraceExporter({
    ...exporterOptions,
    url: buildOtlpSignalEndpoint(endpoint, 'traces'),
  });
  const metricExporter = new OTLPMetricExporter({
    ...exporterOptions,
    url: buildOtlpSignalEndpoint(endpoint, 'metrics'),
  });
  const logExporter = new OTLPLogExporter({
    ...exporterOptions,
    url: buildOtlpSignalEndpoint(endpoint, 'logs'),
  });
  const instrumentations = getNodeAutoInstrumentations({
    '@opentelemetry/instrumentation-http': {
      ignoreIncomingRequestHook: (request) => {
        const path = request.url?.split('?', 1)[0];
        return path === '/internal/metrics' || path === '/api/internal/metrics';
      },
    },
  }).filter((instrumentation) => INSTRUMENTATION_ALLOWLIST.has(instrumentation.instrumentationName));

  return new NodeSDK({
    resource: resources.resourceFromAttributes(buildResourceAttributes(env)),
    instrumentations,
    spanProcessors: [
      new tracing.BatchSpanProcessor(traceExporter, TELEMETRY_DEFAULTS),
    ],
    metricReaders: [
      new metrics.PeriodicExportingMetricReader({
        exporter: metricExporter,
        exportIntervalMillis: parsePositiveInteger(
          env.OTEL_METRIC_EXPORT_INTERVAL_MS,
          15_000,
        ),
        exportTimeoutMillis: TELEMETRY_DEFAULTS.exportTimeoutMillis,
        maxExportBatchSize: TELEMETRY_DEFAULTS.maxExportBatchSize,
        cardinalityLimits: { default: 2_000 },
      }),
    ],
    logRecordProcessors: [
      new logs.BatchLogRecordProcessor({
        exporter: logExporter,
        ...TELEMETRY_DEFAULTS,
      }),
    ],
  });
}

export function initializeTelemetry(
  env: Environment = process.env,
  factory: TelemetrySdkFactory = createOpenTelemetrySdk,
): TelemetryRuntime {
  if (!isFullObservabilityMode(env) || !isTelemetryEnabled(env.OTEL_ENABLED)) {
    return {
      enabled: false,
      shutdown: async () => undefined,
    };
  }

  let sdk: TelemetrySdk | undefined;
  try {
    sdk = factory(env);
    sdk.start();
  } catch {
    return {
      enabled: false,
      shutdown: async () => {
        try {
          await sdk?.shutdown();
        } catch {
          // Telemetry startup/export failures must never prevent API availability.
        }
      },
    };
  }
  let shutdownPromise: Promise<void> | undefined;

  return {
    enabled: true,
    shutdown: () => {
      shutdownPromise ??= Promise.resolve(sdk.shutdown());
      return shutdownPromise;
    },
  };
}

function parsePositiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export const telemetry = initializeTelemetry();

import {
  buildOtlpSignalEndpoint,
  buildResourceAttributes,
  isTelemetryEnabled,
  TELEMETRY_DEFAULTS,
} from './telemetry.config';
import { initializeTelemetry } from '../../telemetry';

describe('telemetry configuration', () => {
  it('builds stable resource attributes without request-scoped values', () => {
    expect(buildResourceAttributes({
      NODE_ENV: 'test',
      OTEL_SERVICE_NAME: 'platform-template-backend',
      APP_VERSION: '1.2.3',
      INSTANCE_ID: 'backend-1',
      X_REQUEST_ID: 'must-not-be-used',
    })).toEqual({
      'service.name': 'platform-template-backend',
      'service.version': '1.2.3',
      'service.instance.id': 'backend-1',
      'deployment.environment': 'test',
    });
  });

  it('uses safe resource defaults', () => {
    expect(buildResourceAttributes({ NODE_ENV: 'test' })).toEqual(expect.objectContaining({
      'service.name': 'platform-template-backend',
      'deployment.environment': 'test',
    }));
  });

  it('normalizes the generic OTLP endpoint for every signal', () => {
    expect(buildOtlpSignalEndpoint('http://alloy:4318/', 'traces'))
      .toBe('http://alloy:4318/v1/traces');
    expect(buildOtlpSignalEndpoint('http://alloy:4318/v1/metrics', 'metrics'))
      .toBe('http://alloy:4318/v1/metrics');
  });

  it('only enables exporters for an explicit true value', () => {
    expect(isTelemetryEnabled('true')).toBe(true);
    expect(isTelemetryEnabled('TRUE')).toBe(true);
    expect(isTelemetryEnabled('1')).toBe(false);
    expect(isTelemetryEnabled(undefined)).toBe(false);
  });

  it('uses bounded batch exporter defaults', () => {
    expect(TELEMETRY_DEFAULTS).toEqual({
      exportTimeoutMillis: 5_000,
      scheduledDelayMillis: 2_000,
      maxQueueSize: 2_048,
      maxExportBatchSize: 512,
    });
  });

  it('does not construct an SDK or leave shutdown work when disabled', async () => {
    const factory = jest.fn();

    const runtime = initializeTelemetry({ OTEL_ENABLED: 'false' }, factory);

    expect(runtime.enabled).toBe(false);
    expect(factory).not.toHaveBeenCalled();
    await expect(runtime.shutdown()).resolves.toBeUndefined();
    expect(factory).not.toHaveBeenCalled();
  });

  it('does not construct an SDK in basic mode even when OTEL is explicitly enabled', async () => {
    const factory = jest.fn();

    const runtime = initializeTelemetry({
      OBSERVABILITY_MODE: 'basic',
      OTEL_ENABLED: 'true',
    }, factory);

    expect(runtime.enabled).toBe(false);
    expect(factory).not.toHaveBeenCalled();
    await expect(runtime.shutdown()).resolves.toBeUndefined();
  });

  it('starts once and shuts the enabled SDK down idempotently', async () => {
    const sdk = {
      start: jest.fn(),
      shutdown: jest.fn().mockResolvedValue(undefined),
    };
    const factory = jest.fn().mockReturnValue(sdk);

    const runtime = initializeTelemetry({
      OBSERVABILITY_MODE: 'full',
      OTEL_ENABLED: 'true',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://alloy:4318',
    }, factory);

    expect(runtime.enabled).toBe(true);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(sdk.start).toHaveBeenCalledTimes(1);

    await Promise.all([runtime.shutdown(), runtime.shutdown()]);
    expect(sdk.shutdown).toHaveBeenCalledTimes(1);
  });
});

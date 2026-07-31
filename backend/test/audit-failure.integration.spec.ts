import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AuditDeliveryService } from '../src/common/observability/audit/audit-delivery.service';
import { AuditOutboxService } from '../src/common/observability/audit/audit-outbox.service';
import { SensitiveDataSanitizer } from '../src/common/observability/sensitive-data-sanitizer';
import { initializeTelemetry } from '../src/telemetry';
import { AlertEventService } from '../src/domains/system-logs/alert-event.service';
import { GrafanaWebhookController } from '../src/domains/system-logs/grafana-webhook.controller';

const event = {
  eventId: 'failure-matrix-1', actorDomain: 'TENANT' as const, tenantId: 7,
  requestId: 'request-1', module: 'users', action: 'UPDATE' as const,
  semanticAction: 'PASSWORD_RESET', targetType: 'User', success: true,
  occurredAt: '2026-07-31T00:00:00.000Z',
};

describe('audit failure matrix', () => {
  function delivery(queueAdd: jest.Mock, persist: jest.Mock) {
    return new AuditDeliveryService(
      { add: queueAdd } as any,
      { persist } as any,
      new SensitiveDataSanitizer(),
      { recordAudit: jest.fn(), recordAuditDelivery: jest.fn() } as any,
      { error: jest.fn() } as any,
    );
  }

  it('falls back to PostgreSQL when Redis is down', async () => {
    const persist = jest.fn().mockResolvedValue(undefined);
    await expect(delivery(jest.fn().mockRejectedValue(new Error('redis down')), persist).enqueue(event))
      .resolves.toEqual({ acceptedBy: 'postgresql' });
    expect(persist).toHaveBeenCalledWith(expect.objectContaining({ eventId: event.eventId }));
  });

  it('retains the audit in Redis while PostgreSQL is down', async () => {
    const persist = jest.fn().mockRejectedValue(new Error('postgres down'));
    await expect(delivery(jest.fn().mockResolvedValue(undefined), persist).enqueue(event))
      .resolves.toEqual({ acceptedBy: 'redis' });
    expect(persist).not.toHaveBeenCalled();
  });

  it('propagates a critical outbox failure so the business transaction rolls back', async () => {
    const outbox = new AuditOutboxService(
      { prepare: jest.fn((value) => value) } as any,
      { requireTenantId: jest.fn(() => 7) } as any,
    );
    const committed: string[] = [];
    const transaction = async (callback: (tx: any) => Promise<void>) => {
      const staged: string[] = [];
      await callback({
        user: { update: jest.fn(async () => staged.push('business-update')) },
        auditOutbox: { create: jest.fn().mockRejectedValue(new Error('outbox unavailable')) },
      });
      committed.push(...staged);
    };

    await expect(transaction(async (tx) => {
      await tx.user.update();
      await outbox.append(tx, event);
    })).rejects.toThrow('outbox unavailable');
    expect(committed).toEqual([]);
  });

  it('does not fail an API path when telemetry startup/export wiring fails', async () => {
    const runtime = initializeTelemetry(
      { OTEL_ENABLED: 'true' },
      () => ({ start: () => { throw new Error('collector unavailable'); }, shutdown: async () => undefined }),
    );
    const businessCall = async () => ({ ok: true });

    await expect(businessCall()).resolves.toEqual({ ok: true });
    await expect(runtime.shutdown()).resolves.toBeUndefined();
    expect(runtime.enabled).toBe(false);
  });
});

describe('Grafana webhook failure and idempotency matrix', () => {
  const configuredToken = 'test-webhook-token-with-at-least-32-characters';
  const payload = {
    status: 'firing',
    alerts: [{
      status: 'firing', fingerprint: 'stable-fingerprint',
      labels: { alertname: 'HighErrorRate', actor_domain: 'SYSTEM' },
      startsAt: '2026-07-31T00:00:00.000Z',
    }],
  };

  beforeEach(() => { process.env.GRAFANA_WEBHOOK_TOKEN = configuredToken; });

  it('rejects invalid authentication and malformed payloads', async () => {
    const controller = new GrafanaWebhookController({ ingest: jest.fn() } as any);
    await expect(controller.receive({ 'x-observability-webhook-token': 'wrong' }, payload))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.receive(
      { 'x-observability-webhook-token': configuredToken },
      { alerts: [] },
    )).rejects.toBeInstanceOf(BadRequestException);
  });

  it('maps duplicate deliveries to the same database event ID', async () => {
    const upsert = jest.fn().mockResolvedValue({});
    const alerts = new AlertEventService(
      { alertEvent: { upsert } } as any,
      { alertEvent: { upsert } } as any,
      { run: jest.fn() } as any,
      new SensitiveDataSanitizer(),
      { recordAlert: jest.fn() } as any,
    );
    const controller = new GrafanaWebhookController(alerts);
    const headers = { 'x-observability-webhook-token': configuredToken };
    await controller.receive(headers, payload);
    await controller.receive(headers, payload);

    expect(upsert).toHaveBeenCalledTimes(2);
    expect(upsert.mock.calls[0][0].where.eventId).toBe(upsert.mock.calls[1][0].where.eventId);
  });
});

const runtimeEnabled = process.env.OBSERVABILITY_RUNTIME_TESTS === 'true';
const requireRuntime = process.env.OBSERVABILITY_REQUIRE_RUNTIME === 'true';
if (requireRuntime && !runtimeEnabled) {
  throw new Error('OBSERVABILITY_REQUIRE_RUNTIME=true requires OBSERVABILITY_RUNTIME_TESTS=true');
}
(runtimeEnabled ? describe : describe.skip)('runtime failure injection', () => {
  it.each([
    'redis-down', 'postgres-down', 'critical-outbox-rollback',
    'minio-down', 'grafana-invalid', 'grafana-duplicate', 'otel-exporter-down',
  ])('executes the %s adapter against real dependencies', async (scenario) => {
    const url = process.env.OBSERVABILITY_FAILURE_MATRIX_URL;
    if (!url) throw new Error('OBSERVABILITY_FAILURE_MATRIX_URL is required for runtime failure tests');
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(process.env.OBSERVABILITY_RUNTIME_TOKEN
          ? { authorization: `Bearer ${process.env.OBSERVABILITY_RUNTIME_TOKEN}` } : {}),
      },
      body: JSON.stringify({ scenario }),
    });
    expect(response.ok).toBe(true);
    await expect(response.json()).resolves.toEqual(expect.objectContaining({ passed: true }));
  });
});

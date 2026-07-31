import { LogAction } from '@prisma/client';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { MetricsService } from '../metrics.service';
import { SensitiveDataSanitizer } from '../sensitive-data-sanitizer';
import { AuditDeliveryService } from './audit-delivery.service';
import { AuditWorker } from './audit.worker';
import {
  AUDIT_QUEUE_LOGICAL_NAME,
  AUDIT_QUEUE_NAME,
  AUDIT_QUEUE_PREFIX,
  AuditEnvelope,
} from './audit.types';

function event(overrides: Partial<AuditEnvelope> = {}): AuditEnvelope {
  return {
    eventId: 'event-1',
    actorDomain: 'TENANT',
    tenantId: 3,
    actorId: 4,
    requestId: 'request-1',
    module: 'users',
    action: LogAction.UPDATE,
    semanticAction: 'UPDATE_USER',
    targetType: 'user',
    success: true,
    occurredAt: '2026-07-31T00:00:00.000Z',
    ...overrides,
  };
}

describe('AuditDeliveryService', () => {
  it('maps the approved logical queue name to the BullMQ-compatible Redis namespace', () => {
    expect(AUDIT_QUEUE_LOGICAL_NAME).toBe('observability:audit');
    expect(`${AUDIT_QUEUE_PREFIX}:${AUDIT_QUEUE_NAME}`).toBe(AUDIT_QUEUE_LOGICAL_NAME);
  });

  it('durably accepts a bounded sanitized Redis job with deterministic retries', async () => {
    const passwordCanary = ['canary', 'password'].join('-');
    const apiKeyCanary = ['canary', 'key'].join('-');
    const queue = { add: jest.fn().mockResolvedValue({ id: 'event-1' }), close: jest.fn() };
    const worker = { persist: jest.fn() };
    const metrics = { recordAudit: jest.fn(), recordAuditDelivery: jest.fn() };
    const service = new AuditDeliveryService(
      queue as any,
      worker as any,
      new SensitiveDataSanitizer(),
      metrics as any,
      { error: jest.fn() } as any,
    );

    await expect(service.enqueue(event({
      afterValue: { password: passwordCanary },
      requestBody: JSON.stringify({ nested: { apiKey: apiKeyCanary } }),
    })))
      .resolves.toEqual({ acceptedBy: 'redis' });

    const [, payload, options] = queue.add.mock.calls[0];
    expect(JSON.stringify(payload)).not.toContain(passwordCanary);
    expect(JSON.stringify(payload)).not.toContain(apiKeyCanary);
    expect(Buffer.byteLength(JSON.stringify(payload), 'utf8')).toBeLessThanOrEqual(64 * 1024);
    expect(options).toEqual(expect.objectContaining({
      jobId: 'event-1',
      attempts: 8,
      backoff: { type: 'exponential', delay: 1_000 },
    }));
    expect(worker.persist).not.toHaveBeenCalled();
    expect(metrics.recordAudit).toHaveBeenCalledWith({
      module: 'users',
      action: 'UPDATE_USER',
      success: true,
    });
    expect(metrics.recordAuditDelivery).toHaveBeenCalledWith({ outcome: 'redis_accepted' });
  });

  it('falls back to PostgreSQL when Redis is unavailable', async () => {
    const queue = { add: jest.fn().mockRejectedValue(new Error('redis down')) };
    const worker = { persist: jest.fn().mockResolvedValue(undefined) };
    const metrics = { recordAudit: jest.fn(), recordAuditDelivery: jest.fn() };
    const service = new AuditDeliveryService(
      queue as any,
      worker as any,
      new SensitiveDataSanitizer(),
      metrics as any,
      { error: jest.fn() } as any,
    );

    await expect(service.enqueue(event())).resolves.toEqual({ acceptedBy: 'postgresql' });
    expect(worker.persist).toHaveBeenCalledWith(expect.objectContaining({ eventId: 'event-1' }));
    expect(metrics.recordAuditDelivery).toHaveBeenCalledWith({ outcome: 'postgres_fallback' });
  });

  it('rejects acceptance only when Redis and PostgreSQL are both unavailable', async () => {
    const service = new AuditDeliveryService(
      { add: jest.fn().mockRejectedValue(new Error('redis down')) } as any,
      { persist: jest.fn().mockRejectedValue(new Error('postgres down')) } as any,
      new SensitiveDataSanitizer(),
      { recordAudit: jest.fn() } as any,
      { error: jest.fn() } as any,
    );

    await expect(service.enqueue(event())).rejects.toThrow('审计事件无法被可靠接收');
  });

  it('rejects malformed envelopes before either durable channel', async () => {
    const queue = { add: jest.fn() };
    const worker = { persist: jest.fn() };
    const service = new AuditDeliveryService(
      queue as any,
      worker as any,
      new SensitiveDataSanitizer(),
      { recordAudit: jest.fn() } as any,
      { error: jest.fn() } as any,
    );

    await expect(service.enqueue(event({ eventId: '' }))).rejects.toThrow('eventId');
    expect(queue.add).not.toHaveBeenCalled();
    expect(worker.persist).not.toHaveBeenCalled();
  });

  it('does not let metrics or logging failures alter durable acceptance', async () => {
    const service = new AuditDeliveryService(
      { add: jest.fn().mockResolvedValue({}) } as any,
      { persist: jest.fn() } as any,
      new SensitiveDataSanitizer(),
      {
        recordAudit: jest.fn(() => { throw new Error('metrics down'); }),
        recordAuditDelivery: jest.fn(() => { throw new Error('metrics down'); }),
      } as unknown as MetricsService,
      { error: jest.fn(() => { throw new Error('logger down'); }) } as any,
    );

    await expect(service.enqueue(event())).resolves.toEqual({ acceptedBy: 'redis' });
  });
});

describe('AuditWorker', () => {
  function createWorker(tenantCreate = jest.fn().mockResolvedValue({})) {
    const tenantContext = new TenantContextService();
    const tenantPrisma = {
      withTenantData: jest.fn((data) => ({ ...data, tenantId: tenantContext.requireTenantId() })),
      operationLog: { create: tenantCreate },
      logDeadLetter: { create: jest.fn().mockResolvedValue({}) },
    };
    const platformPrisma = {
      platformOperationLog: { create: jest.fn().mockResolvedValue({}) },
      logDeadLetter: { create: jest.fn().mockResolvedValue({}) },
    };
    const metrics = {
      recordAuditDelivery: jest.fn(),
      setAuditQueueLag: jest.fn(),
    };
    return {
      worker: new AuditWorker(
        {} as any,
        tenantContext,
        tenantPrisma as any,
        platformPrisma as any,
        new SensitiveDataSanitizer(),
        metrics as any,
        { error: jest.fn() } as any,
      ),
      tenantContext,
      tenantPrisma,
      platformPrisma,
      metrics,
    };
  }

  it('persists tenant events inside their TenantContext and treats duplicate eventId as success', async () => {
    const tenantCreate = jest.fn()
      .mockImplementationOnce(async () => ({ id: 1 }))
      .mockRejectedValueOnce({ code: 'P2002' });
    const { worker, tenantContext } = createWorker(tenantCreate);

    await worker.persist(event());
    await expect(worker.persist(event())).resolves.toBeUndefined();
    expect(tenantContext.getTenantId()).toBeUndefined();
    expect(tenantCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ eventId: 'event-1', tenantId: 3 }),
    });
  });

  it('creates an idempotent dead letter after retry exhaustion', async () => {
    const { worker, tenantPrisma, metrics } = createWorker();
    await worker.recordDeadLetter(event(), 8, new Error('postgres down'));

    expect(tenantPrisma.logDeadLetter.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventId: 'event-1',
        tenantId: 3,
        eventType: 'AUDIT',
        attempts: 8,
        status: 'DEAD',
      }),
    });
    expect(metrics.recordAuditDelivery).toHaveBeenCalledWith({ outcome: 'dead_letter' });
  });

  it('does not increment the dead-letter outcome for an idempotent duplicate', async () => {
    const duplicate = jest.fn().mockRejectedValue({ code: 'P2002' });
    const { worker, metrics } = createWorker();
    (worker as any).tenantPrisma.logDeadLetter.create = duplicate;

    await expect(worker.recordDeadLetter(event(), 8, new Error('postgres down')))
      .resolves.toBeUndefined();
    expect(metrics.recordAuditDelivery).not.toHaveBeenCalledWith({ outcome: 'dead_letter' });
  });
});

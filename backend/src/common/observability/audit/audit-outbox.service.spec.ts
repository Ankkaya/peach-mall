import { LogAction } from '@prisma/client';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { AuditOutboxDispatcher } from './audit-outbox.dispatcher';
import { AuditOutboxService } from './audit-outbox.service';
import { AuditEnvelope } from './audit.types';

function event(overrides: Partial<AuditEnvelope> = {}): AuditEnvelope {
  return {
    eventId: 'critical-1',
    actorDomain: 'TENANT',
    tenantId: 7,
    actorId: 9,
    requestId: 'request-1',
    module: 'users',
    action: LogAction.UPDATE,
    semanticAction: 'RESET_PASSWORD',
    targetType: 'user',
    targetId: '12',
    success: true,
    occurredAt: '2026-07-31T00:00:00.000Z',
    ...overrides,
  };
}

describe('AuditOutboxService', () => {
  it('appends a prepared PENDING event through the caller transaction', async () => {
    const tenantContext = new TenantContextService();
    const create = jest.fn().mockResolvedValue({});
    const service = new AuditOutboxService(
      { prepare: jest.fn((value) => value) } as any,
      tenantContext,
    );

    await tenantContext.run({ tenantId: 7 }, () => service.append(
      { auditOutbox: { create } } as any,
      event(),
    ));

    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventId: 'critical-1',
        tenantId: 7,
        actorDomain: 'TENANT',
        status: 'PENDING',
        payload: expect.objectContaining({ semanticAction: 'RESET_PASSWORD' }),
      }),
    });
  });

  it('fails closed when a tenant event does not match the active transaction tenant', async () => {
    const tenantContext = new TenantContextService();
    const create = jest.fn();
    const service = new AuditOutboxService(
      { prepare: jest.fn((value) => value) } as any,
      tenantContext,
    );

    await expect(tenantContext.run({ tenantId: 8 }, () => service.append(
      { auditOutbox: { create } } as any,
      event(),
    ))).rejects.toThrow('tenantId');
    expect(create).not.toHaveBeenCalled();
  });
});

describe('AuditOutboxDispatcher', () => {
  function setup(rowOverrides: Record<string, unknown> = {}) {
    const row = {
      id: 1,
      eventId: 'critical-1',
      payload: event(),
      attempts: 0,
      createdAt: new Date(),
      ...rowOverrides,
    };
    const auditOutbox = {
      findMany: jest.fn().mockResolvedValue([row]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn().mockResolvedValue({}),
    };
    const delivery = { enqueue: jest.fn().mockResolvedValue({ acceptedBy: 'redis' }) };
    const worker = { recordDeadLetter: jest.fn().mockResolvedValue(undefined) };
    const metrics = { recordAuditDelivery: jest.fn() };
    const dispatcher = new AuditOutboxDispatcher(
      { auditOutbox } as any,
      delivery as any,
      worker as any,
      { sanitize: jest.fn((value) => value) } as any,
      metrics as any,
      { error: jest.fn() } as any,
    );
    return { dispatcher, auditOutbox, delivery, worker, metrics };
  }

  it('claims a row conditionally before enqueueing and marks it delivered', async () => {
    const { dispatcher, auditOutbox, delivery } = setup();
    await expect(dispatcher.dispatchBatch()).resolves.toBe(1);

    expect(auditOutbox.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: 1,
        OR: expect.arrayContaining([expect.objectContaining({ status: 'PENDING' })]),
      }),
      data: expect.objectContaining({ status: 'PROCESSING', attempts: { increment: 1 } }),
    });
    expect(delivery.enqueue).toHaveBeenCalledWith(expect.objectContaining({ eventId: 'critical-1' }));
    expect(auditOutbox.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: expect.objectContaining({ status: 'DELIVERED' }),
    });
  });

  it('does not process a row claimed by another dispatcher', async () => {
    const { dispatcher, auditOutbox, delivery } = setup();
    auditOutbox.updateMany.mockResolvedValue({ count: 0 });
    await expect(dispatcher.dispatchBatch()).resolves.toBe(0);
    expect(delivery.enqueue).not.toHaveBeenCalled();
  });

  it('can atomically reclaim a stale PROCESSING row after a dispatcher crash', async () => {
    const { dispatcher, auditOutbox, delivery } = setup({
      status: 'PROCESSING',
      claimedAt: new Date('2026-07-30T00:00:00.000Z'),
    });
    await expect(dispatcher.dispatchBatch()).resolves.toBe(1);
    expect(auditOutbox.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ OR: expect.arrayContaining([
        expect.objectContaining({ status: 'PROCESSING' }),
      ]) }),
    }));
    expect(auditOutbox.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: 1,
        OR: expect.arrayContaining([expect.objectContaining({ status: 'PROCESSING' })]),
      }),
    }));
    expect(delivery.enqueue).toHaveBeenCalledTimes(1);
  });

  it('marks exhausted rows DEAD and records a dead letter', async () => {
    const { dispatcher, auditOutbox, delivery, worker } = setup({ attempts: 7 });
    delivery.enqueue.mockRejectedValue(new Error('stores down'));
    await expect(dispatcher.dispatchBatch()).resolves.toBe(0);

    expect(auditOutbox.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: expect.objectContaining({ status: 'DEAD', lastError: 'stores down' }),
    });
    expect(worker.recordDeadLetter).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: 'critical-1' }),
      8,
      expect.any(Error),
    );
  });

  it('records a fixed retry outcome only after scheduling a non-exhausted retry', async () => {
    const { dispatcher, auditOutbox, delivery, metrics } = setup({ attempts: 2 });
    delivery.enqueue.mockRejectedValue(new Error('stores down'));

    await expect(dispatcher.dispatchBatch()).resolves.toBe(0);
    expect(auditOutbox.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'PENDING' }),
    }));
    expect(metrics.recordAuditDelivery).toHaveBeenCalledWith({ outcome: 'retry' });
  });

  it('does not mark an exhausted outbox row DEAD until dead-letter persistence succeeds', async () => {
    const { dispatcher, auditOutbox, delivery, worker } = setup({ attempts: 7 });
    delivery.enqueue.mockRejectedValue(new Error('stores down'));
    worker.recordDeadLetter.mockRejectedValue(new Error('dead-letter store down'));

    await expect(dispatcher.dispatchBatch()).rejects.toThrow('dead-letter store down');
    expect(auditOutbox.update).not.toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'DEAD' }),
    }));
  });
});

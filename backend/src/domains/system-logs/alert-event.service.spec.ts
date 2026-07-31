import { AlertEventService } from './alert-event.service';

describe('AlertEventService', () => {
  const tenantDelegate = { upsert: jest.fn().mockResolvedValue({ id: 1 }) };
  const tenantPrisma = { alertEvent: tenantDelegate };
  const platformDelegate = { upsert: jest.fn().mockResolvedValue({ id: 2 }), update: jest.fn() };
  const platformPrisma = { alertEvent: platformDelegate };
  const tenantContext = { run: jest.fn((_c, cb) => cb()) };
  const sanitizer = { sanitize: jest.fn((value) => value) };
  const metrics = { recordAlert: jest.fn() };

  beforeEach(() => jest.clearAllMocks());

  function service() {
    return new AlertEventService(
      tenantPrisma as any,
      platformPrisma as any,
      tenantContext as any,
      sanitizer as any,
      metrics as any,
    );
  }

  it('uses stable eventId atomic upsert for repeated FIRING notifications', async () => {
    const input = {
      actorDomain: 'SYSTEM' as const,
      fingerprint: 'f1', ruleName: 'HighErrors', lifecycle: 'FIRING' as const,
      startsAt: '2026-07-31T00:00:00.000Z', labels: { severity: 'warning' }, annotations: {},
    };
    await service().ingest(input);
    await service().ingest(input);
    const first = platformDelegate.upsert.mock.calls[0][0];
    const second = platformDelegate.upsert.mock.calls[1][0];
    expect(first.where.eventId).toBe(second.where.eventId);
    expect(first.update).toEqual(expect.objectContaining({ repeatCount: { increment: 1 } }));
    expect(platformDelegate.upsert).toHaveBeenCalledTimes(2);
  });

  it('updates the same event atomically when Grafana sends RESOLVED', async () => {
    const base = {
      actorDomain: 'SYSTEM' as const, fingerprint: 'f1', ruleName: 'HighErrors',
      startsAt: '2026-07-31T00:00:00.000Z', labels: {}, annotations: {},
    };
    await service().ingest({ ...base, lifecycle: 'FIRING' });
    await service().ingest({ ...base, lifecycle: 'RESOLVED', resolvedAt: '2026-07-31T00:10:00.000Z' });
    expect(platformDelegate.upsert.mock.calls[0][0].where.eventId)
      .toBe(platformDelegate.upsert.mock.calls[1][0].where.eventId);
    expect(platformDelegate.upsert.mock.calls[1][0].update).toEqual(expect.objectContaining({
      lifecycle: 'RESOLVED', resolvedAt: new Date('2026-07-31T00:10:00.000Z'),
    }));
  });

  it('runs tenant alerts only through the tenant delegate and tenant context', async () => {
    await service().ingest({
      actorDomain: 'TENANT', tenantId: 7, fingerprint: 'f1', ruleName: 'HighErrors',
      lifecycle: 'FIRING', startsAt: '2026-07-31T00:00:00.000Z', labels: {}, annotations: {},
    });
    expect(tenantContext.run).toHaveBeenCalledWith({ tenantId: 7 }, expect.any(Function));
    expect(tenantDelegate.upsert).toHaveBeenCalled();
    expect(platformDelegate.upsert).not.toHaveBeenCalled();
  });
});

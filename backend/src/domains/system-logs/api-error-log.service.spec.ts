import { ApiErrorLogService } from './api-error-log.service';

describe('ApiErrorLogService', () => {
  const tenantDelegate = { upsert: jest.fn().mockResolvedValue({ id: 1 }) };
  const tenantPrisma = { apiErrorLog: tenantDelegate };
  const platformDelegate = { upsert: jest.fn().mockResolvedValue({ id: 2 }) };
  const platformPrisma = { apiErrorLog: platformDelegate };
  const tenantContext = { run: jest.fn((_ctx, cb) => cb()) };
  const sanitizer = { sanitize: jest.fn((value) => value) };

  const input = {
    actorDomain: 'TENANT' as const,
    tenantId: 7,
    requestId: 'request-1',
    fingerprint: 'fingerprint-1',
    exceptionClass: 'Error',
    message: 'boom',
    exceptionStack: 'Error: boom\n at app (/srv/src/a.ts:1:1)',
    statusCode: 500,
    occurredAt: new Date('2026-07-31T00:00:00.000Z'),
  };

  beforeEach(() => jest.clearAllMocks());

  function service() {
    return new ApiErrorLogService(
      tenantPrisma as any, platformPrisma as any, tenantContext as any, sanitizer as any,
    );
  }

  it('atomically aggregates a tenant fingerprint in tenant context', async () => {
    await service().record(input);
    expect(tenantContext.run).toHaveBeenCalledWith({ tenantId: 7 }, expect.any(Function));
    expect(tenantDelegate.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { aggregationKey: expect.stringMatching(/^[a-f0-9]{64}$/) },
      update: expect.objectContaining({ occurrenceCount: { increment: 1 } }),
      create: expect.objectContaining({ tenantId: 7, fingerprint: 'fingerprint-1' }),
    }));
    expect(platformDelegate.upsert).not.toHaveBeenCalled();
  });

  it('never shares aggregation keys across tenant/platform/anonymous scopes', () => {
    const instance = service();
    expect(instance.aggregationKey('TENANT', 7, 'same'))
      .not.toBe(instance.aggregationKey('TENANT', 8, 'same'));
    expect(instance.aggregationKey('PLATFORM', undefined, 'same'))
      .not.toBe(instance.aggregationKey('ANONYMOUS', undefined, 'same'));
  });

  it('bounds and sanitizes the stored stack while retaining original byte count', async () => {
    sanitizer.sanitize.mockReturnValueOnce('safe-stack');
    await service().record({ ...input, exceptionStack: 'x'.repeat(70 * 1024) });
    expect(tenantDelegate.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        exceptionStack: 'safe-stack',
        truncated: true,
        originalBytes: 70 * 1024,
      }),
    }));
  });
});

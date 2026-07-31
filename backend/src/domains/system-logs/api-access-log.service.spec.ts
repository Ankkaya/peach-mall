import { ApiAccessLogService } from './api-access-log.service';

const tenantRecord = {
  actorDomain: 'TENANT' as const,
  tenantId: 7,
  requestId: 'r1',
  route: '/users/:id',
  method: 'GET',
  statusCode: 200,
  duration: 12,
  startedAt: new Date('2026-07-31T00:00:00.000Z'),
  endedAt: new Date('2026-07-31T00:00:00.012Z'),
  slow: false,
};

describe('ApiAccessLogService', () => {
  const tenantDelegate = { createMany: jest.fn().mockResolvedValue({ count: 1 }) };
  const tenantPrisma = { apiAccessLog: tenantDelegate };
  const platformDelegate = { createMany: jest.fn().mockResolvedValue({ count: 1 }) };
  const platformPrisma = { apiAccessLog: platformDelegate };
  const tenantContext = { run: jest.fn((_ctx, callback) => callback()) };
  const logger = { error: jest.fn(), warn: jest.fn() };

  beforeEach(() => jest.clearAllMocks());

  it('batches tenant records inside their captured tenant context without explicit ids', async () => {
    const service = new ApiAccessLogService(
      tenantPrisma as any, platformPrisma as any, tenantContext as any, logger as any,
    );
    service.enqueue(tenantRecord);
    service.enqueue({ ...tenantRecord, requestId: 'r2' });
    await service.flush();
    service.onModuleDestroy();

    expect(tenantContext.run).toHaveBeenCalledWith({ tenantId: 7 }, expect.any(Function));
    expect(tenantDelegate.createMany).toHaveBeenCalledWith({ data: [
      expect.not.objectContaining({ id: expect.anything() }),
      expect.not.objectContaining({ id: expect.anything() }),
    ] });
    expect(platformDelegate.createMany).not.toHaveBeenCalled();
  });

  it('isolates platform/system/anonymous writes and swallows persistence failures', async () => {
    platformDelegate.createMany.mockRejectedValueOnce(new Error('db down'));
    const service = new ApiAccessLogService(
      tenantPrisma as any, platformPrisma as any, tenantContext as any, logger as any,
    );
    expect(() => service.enqueue({ ...tenantRecord, actorDomain: 'SYSTEM', tenantId: undefined }))
      .not.toThrow();
    await expect(service.flush()).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalled();
    service.onModuleDestroy();
  });
});

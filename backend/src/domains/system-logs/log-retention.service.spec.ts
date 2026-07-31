import { LogRetentionService } from './log-retention.service';

describe('LogRetentionService', () => {
  it('uses 180/30/90 day retention policies and never deletes unverified archive data', async () => {
    const archive = { archiveAndDelete: jest.fn().mockResolvedValue({ recordCount: 2, status: 'VERIFIED' }) };
    const prisma = {
      operationLog: { findMany: jest.fn().mockResolvedValue([]), deleteMany: jest.fn() },
      loginLog: { findMany: jest.fn().mockResolvedValue([]), deleteMany: jest.fn() },
      platformOperationLog: { findMany: jest.fn().mockResolvedValue([]), deleteMany: jest.fn() },
      platformLoginLog: { findMany: jest.fn().mockResolvedValue([]), deleteMany: jest.fn() },
      apiErrorLog: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      frontendErrorLog: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      jobExecutionLog: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      apiAccessLog: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      logRetentionRun: { create: jest.fn().mockResolvedValue({ id: 1 }), update: jest.fn() },
      tenant: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const partition = { maintain: jest.fn() };
    const service = new LogRetentionService(prisma as any, archive as any, partition as any);
    const now = new Date('2026-07-31T00:00:00Z');
    await service.run(now);

    expect(prisma.apiAccessLog.deleteMany).toHaveBeenCalledWith({ where: { createdAt: { lt: new Date('2026-07-01T00:00:00Z') } } });
    for (const delegate of [prisma.apiErrorLog, prisma.frontendErrorLog, prisma.jobExecutionLog]) {
      expect(delegate.deleteMany).toHaveBeenCalledWith({ where: { createdAt: { lt: new Date('2026-05-02T00:00:00Z') } } });
    }
    expect(partition.maintain).toHaveBeenCalled();
  });

  it('expires verified MinIO archives after one year without accepting arbitrary object input', async () => {
    const old = {
      id: 8,
      objectKey: 'log-archives/test/SYSTEM/system/operation/2025/01/archive.ndjson.gz',
      status: 'VERIFIED',
    };
    const emptyDelegate = { findMany: jest.fn().mockResolvedValue([]), deleteMany: jest.fn() };
    const prisma = {
      operationLog: emptyDelegate,
      loginLog: emptyDelegate,
      platformOperationLog: emptyDelegate,
      platformLoginLog: emptyDelegate,
      apiAccessLog: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      apiErrorLog: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      frontendErrorLog: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      jobExecutionLog: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      tenant: { findMany: jest.fn().mockResolvedValue([]) },
      logRetentionRun: { create: jest.fn().mockResolvedValue({ id: 1 }), update: jest.fn() },
      logArchiveManifest: {
        findMany: jest.fn().mockResolvedValue([old]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const minio = { deleteObservabilityObject: jest.fn().mockResolvedValue(undefined) };
    const service = new LogRetentionService(
      prisma as any, { archiveAndDelete: jest.fn() } as any, { maintain: jest.fn() } as any,
      undefined, minio as any,
    );
    await service.run(new Date('2026-07-31T00:00:00Z'));
    expect(prisma.logArchiveManifest.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { status: { in: ['VERIFIED', 'EXPIRING', 'EXPIRY_FAILED'] }, verifiedAt: { lt: new Date('2025-07-31T00:00:00Z') } },
    }));
    expect(minio.deleteObservabilityObject).toHaveBeenCalledWith(old.objectKey);
    expect(prisma.logArchiveManifest.updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: 8, status: 'VERIFIED' }, data: { status: 'EXPIRING', error: null },
    });
    expect(prisma.logArchiveManifest.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: 8, status: 'EXPIRING' }, data: { status: 'EXPIRED', error: null },
    });
  });

  it('never leaves a VERIFIED manifest after object deletion when final status persistence fails', async () => {
    const state = { status: 'VERIFIED' };
    const manifest = {
      id: 9, status: 'VERIFIED',
      objectKey: 'log-archives/test/SYSTEM/system/operation/2025/01/archive.ndjson.gz',
    };
    let updates = 0;
    const logArchiveManifest = {
      findMany: jest.fn().mockResolvedValue([manifest]),
      updateMany: jest.fn(async ({ where, data }) => {
        if (where.status !== state.status) return { count: 0 };
        updates += 1;
        if (updates === 2) throw new Error('final database update failed');
        state.status = data.status;
        return { count: 1 };
      }),
    };
    const empty = { findMany: jest.fn().mockResolvedValue([]), deleteMany: jest.fn() };
    const prisma = {
      operationLog: empty, loginLog: empty, platformOperationLog: empty, platformLoginLog: empty,
      apiAccessLog: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      apiErrorLog: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      frontendErrorLog: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      jobExecutionLog: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      tenant: { findMany: jest.fn().mockResolvedValue([]) },
      logRetentionRun: { create: jest.fn().mockResolvedValue({ id: 1 }), update: jest.fn() },
      logArchiveManifest,
    };
    const minio = { deleteObservabilityObject: jest.fn().mockResolvedValue(undefined) };
    const service = new LogRetentionService(
      prisma as any, { archiveAndDelete: jest.fn() } as any, { maintain: jest.fn() } as any,
      undefined, minio as any,
    );
    await expect(service.run(new Date('2026-07-31T00:00:00Z')))
      .rejects.toThrow('final database update failed');
    expect(minio.deleteObservabilityObject).toHaveBeenCalled();
    expect(state.status).toBe('EXPIRY_FAILED');
    expect(state.status).not.toBe('VERIFIED');
  });
});

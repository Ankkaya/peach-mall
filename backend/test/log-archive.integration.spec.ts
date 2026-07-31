import { LogRetentionService } from '../src/domains/system-logs/log-retention.service';

describe('archive failure matrix', () => {
  it('halts retention before source deletion when MinIO archive upload fails', async () => {
    const operationLog = {
      findMany: jest.fn().mockResolvedValueOnce([{
        id: 1, eventId: 'event-1', createdAt: new Date('2025-01-01T00:00:00.000Z'),
      }]),
      deleteMany: jest.fn(),
    };
    const accessDelete = jest.fn();
    const prisma = {
      logRetentionRun: {
        create: jest.fn().mockResolvedValue({ id: 1 }), update: jest.fn().mockResolvedValue({}),
      },
      tenant: { findMany: jest.fn().mockResolvedValue([{ id: 7 }]) },
      operationLog,
      loginLog: { findMany: jest.fn().mockResolvedValue([]), deleteMany: jest.fn() },
      platformOperationLog: { findMany: jest.fn().mockResolvedValue([]), deleteMany: jest.fn() },
      platformLoginLog: { findMany: jest.fn().mockResolvedValue([]), deleteMany: jest.fn() },
      apiAccessLog: { deleteMany: accessDelete },
      apiErrorLog: { deleteMany: jest.fn() }, frontendErrorLog: { deleteMany: jest.fn() },
      jobExecutionLog: { deleteMany: jest.fn() },
    };
    const archive = { archiveAndDelete: jest.fn().mockRejectedValue(new Error('minio down')) };
    const service = new LogRetentionService(
      prisma as any,
      archive as any,
      { maintain: jest.fn() } as any,
      { run: (_scope: unknown, callback: () => unknown) => callback() } as any,
    );

    await expect(service.run(new Date('2026-07-31T00:00:00.000Z'))).rejects.toThrow('minio down');
    expect(operationLog.deleteMany).not.toHaveBeenCalled();
    expect(accessDelete).not.toHaveBeenCalled();
    expect(prisma.logRetentionRun.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'FAILED' }),
    }));
  });
});

const runtimeEnabled = process.env.OBSERVABILITY_RUNTIME_TESTS === 'true';
const requireRuntime = process.env.OBSERVABILITY_REQUIRE_RUNTIME === 'true';
if (requireRuntime && !runtimeEnabled) {
  throw new Error('OBSERVABILITY_REQUIRE_RUNTIME=true requires OBSERVABILITY_RUNTIME_TESTS=true');
}
(runtimeEnabled ? describe : describe.skip)('runtime archive round trip', () => {
  it('archives, verifies, restores, and compares data through the runtime adapter', async () => {
    const url = process.env.OBSERVABILITY_ARCHIVE_ROUNDTRIP_URL;
    if (!url) throw new Error('OBSERVABILITY_ARCHIVE_ROUNDTRIP_URL is required for runtime archive tests');
    const response = await fetch(url, {
      method: 'POST',
      headers: process.env.OBSERVABILITY_RUNTIME_TOKEN
        ? { authorization: `Bearer ${process.env.OBSERVABILITY_RUNTIME_TOKEN}` } : {},
    });
    expect(response.ok).toBe(true);
    await expect(response.json()).resolves.toEqual(expect.objectContaining({
      passed: true,
      checksumVerified: true,
      restoredCount: expect.any(Number),
    }));
  });
});

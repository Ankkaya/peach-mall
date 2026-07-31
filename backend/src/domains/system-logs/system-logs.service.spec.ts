import { NotFoundException } from '@nestjs/common';
import { SensitiveDataSanitizer } from '@/common/observability/sensitive-data-sanitizer';
import { SystemLogsService } from './system-logs.service';

const RANGE = {
  page: 2,
  pageSize: 25,
  startTime: '2026-07-01T00:00:00.000Z',
  endTime: '2026-07-31T00:00:00.000Z',
  timeRange: true,
};

function delegate(rows: unknown[] = []) {
  return {
    findMany: jest.fn().mockResolvedValue(rows),
    count: jest.fn().mockResolvedValue(rows.length),
    findFirst: jest.fn().mockResolvedValue(rows[0] ?? null),
    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    create: jest.fn(),
  };
}

function createPrisma(rows: unknown[] = []) {
  return {
    withTenantWhere: jest.fn((where = {}) => ({ ...where, tenantId: 41 })),
    operationLog: delegate(rows),
    loginLog: delegate(rows),
    apiAccessLog: delegate(rows),
    apiErrorLog: delegate(rows),
    frontendErrorLog: delegate(rows),
    jobExecutionLog: delegate(rows),
    alertEvent: delegate(rows),
    logArchiveManifest: delegate(rows),
  } as any;
}

describe('SystemLogsService', () => {
  it.each([
    ['findOperationLogs', 'operationLog'],
    ['findLoginLogs', 'loginLog'],
    ['findAccessLogs', 'apiAccessLog'],
    ['findBackendErrorLogs', 'apiErrorLog'],
    ['findFrontendErrorLogs', 'frontendErrorLog'],
    ['findJobLogs', 'jobExecutionLog'],
    ['findAlerts', 'alertEvent'],
    ['findArchives', 'logArchiveManifest'],
  ] as const)('%s returns a tenant-scoped, stably sorted page', async (method, model) => {
    const row = {
      id: 9,
      createdAt: new Date('2026-07-30T00:00:00.000Z'),
      requestId: 'request-1',
      traceId: 'a'.repeat(32),
      message: 'Bearer very-secret-access-token',
      objectKey: 'private/bucket/key',
    };
    const prisma = createPrisma([row]);
    const service = new SystemLogsService(prisma, new SensitiveDataSanitizer());

    const result = await (service[method] as any)(RANGE);

    expect(result).toMatchObject({ total: 1, page: 2, pageSize: 25 });
    expect(result.list[0].message).toBe('Bearer [REDACTED]');
    expect(result.list[0]).not.toHaveProperty('objectKey');
    expect(result.list[0].grafana).toEqual({ requestId: 'request-1', traceId: 'a'.repeat(32) });
    expect(prisma[model].findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 41 }),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: 25,
      take: 25,
    }));
    expect(prisma[model].count).toHaveBeenCalledWith({
      where: expect.objectContaining({ tenantId: 41 }),
    });
  });

  it('uses the ApiAccessLog composite identity when loading an access-log detail', async () => {
    const row = { id: 7, createdAt: new Date('2026-07-15T12:00:00.000Z') };
    const prisma = createPrisma([row]);
    const service = new SystemLogsService(prisma, new SensitiveDataSanitizer());

    await service.findAccessLog(7, '2026-07-15T12:00:00.000Z');

    expect(prisma.apiAccessLog.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 7, createdAt: row.createdAt, tenantId: 41 },
    }));
  });

  it.each([
    ['findOperationLog', 'operationLog'],
    ['findLoginLog', 'loginLog'],
    ['findJobLog', 'jobExecutionLog'],
    ['findAlert', 'alertEvent'],
    ['findArchive', 'logArchiveManifest'],
  ] as const)('%s loads a tenant-scoped allowlisted detail', async (method, model) => {
    const prisma = createPrisma([{ id: 4, internalCredential: 'must-not-leak' }]);
    const service = new SystemLogsService(prisma, new SensitiveDataSanitizer());

    const result = await (service[method] as any)(4);

    expect(prisma[model].findFirst).toHaveBeenCalledWith({ where: { id: 4, tenantId: 41 } });
    expect(result).not.toHaveProperty('internalCredential');
  });

  it.each(['backend', 'frontend'] as const)('updates only the current tenant %s error', async (source) => {
    const prisma = createPrisma([{ id: 8, processStatus: 'RESOLVED' }]);
    const service = new SystemLogsService(prisma, new SensitiveDataSanitizer());

    await service.updateErrorStatus(source, 8, {
      processStatus: 'RESOLVED',
      processNote: 'fixed',
    }, 77);

    const model = source === 'backend' ? prisma.apiErrorLog : prisma.frontendErrorLog;
    expect(model.updateMany).toHaveBeenCalledWith({
      where: { id: 8, tenantId: 41 },
      data: expect.objectContaining({
        processStatus: 'RESOLVED',
        processNote: 'fixed',
        processedByUserId: 77,
        processedAt: expect.any(Date),
      }),
    });
  });

  it('does not leak whether a cross-tenant error exists', async () => {
    const prisma = createPrisma();
    prisma.apiErrorLog.updateMany.mockResolvedValue({ count: 0 });
    const service = new SystemLogsService(prisma, new SensitiveDataSanitizer());

    await expect(service.updateErrorStatus('backend', 999, {
      processStatus: 'IGNORED',
    }, 77)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('acknowledges only the current tenant alert with the authenticated user', async () => {
    const prisma = createPrisma([{ id: 5, lifecycle: 'ACKNOWLEDGED' }]);
    const service = new SystemLogsService(prisma, new SensitiveDataSanitizer());

    await service.acknowledgeAlert(5, { note: 'handled' }, 77);

    expect(prisma.alertEvent.updateMany).toHaveBeenCalledWith({
      where: { id: 5, tenantId: 41 },
      data: {
        lifecycle: 'ACKNOWLEDGED',
        acknowledgedAt: expect.any(Date),
        acknowledgedByUserId: 77,
        acknowledgeNote: 'handled',
      },
    });
  });
});

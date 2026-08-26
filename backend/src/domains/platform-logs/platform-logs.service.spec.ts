import { SensitiveDataSanitizer } from '@/common/observability/sensitive-data-sanitizer';
import { PlatformLogsService } from './platform-logs.service';

const RANGE = {
  page: 1,
  pageSize: 20,
  startTime: '2026-07-30T00:00:00.000Z',
  endTime: '2026-07-31T00:00:00.000Z',
  timeRange: true as const,
};

function delegate(rows: unknown[] = []) {
  return {
    findMany: jest.fn().mockResolvedValue(rows),
    count: jest.fn().mockResolvedValue(rows.length),
  };
}

describe('PlatformLogsService', () => {
  it.each([
    ['findOperationLogs', 'platformOperationLog'],
    ['findLoginLogs', 'platformLoginLog'],
  ] as const)('%s uses only PlatformPrisma and stable ordering', async (method, model) => {
    const prisma = {
      platformOperationLog: delegate([{ id: 1 }]),
      platformLoginLog: delegate([{ id: 1 }]),
      apiErrorLog: delegate(),
      frontendErrorLog: delegate(),
      alertEvent: delegate([{ id: 1 }]),
    } as any;
    const service = new PlatformLogsService(prisma, new SensitiveDataSanitizer());

    await (service[method] as any)(RANGE);

    expect(prisma[model].findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ actorDomain: 'PLATFORM' }),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 20,
    }));
  });

  it('applies supported platform audit actions without a tenant delegate', async () => {
    const prisma = {
      platformOperationLog: delegate(), platformLoginLog: delegate(), alertEvent: delegate(),
      apiErrorLog: delegate(), frontendErrorLog: delegate(),
    } as any;
    const service = new PlatformLogsService(prisma, new SensitiveDataSanitizer());

    await service.findOperationLogs({ ...RANGE, action: 'CREATE' });

    expect(prisma.platformOperationLog.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ action: 'CREATE', actorDomain: 'PLATFORM' }),
    }));
  });

  it('uses fuzzy module matching and result filters for platform audits', async () => {
    const prisma = {
      platformOperationLog: delegate(), platformLoginLog: delegate(), alertEvent: delegate(),
      apiErrorLog: delegate(), frontendErrorLog: delegate(),
    } as any;
    const service = new PlatformLogsService(prisma, new SensitiveDataSanitizer());

    await service.findOperationLogs({ ...RANGE, module: 'tenant', success: false });

    expect(prisma.platformOperationLog.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        module: { contains: 'tenant', mode: 'insensitive' },
        success: false,
      }),
    }));
  });

  it.each([
    ['saas-tenants', ['saas-tenants', 'tenant']],
    ['system-menus', ['system-menus', 'saas-menus']],
  ])('includes legacy module codes when filtering %s', async (module, aliases) => {
    const prisma = {
      platformOperationLog: delegate(), platformLoginLog: delegate(), alertEvent: delegate(),
      apiErrorLog: delegate(), frontendErrorLog: delegate(),
    } as any;
    const service = new PlatformLogsService(prisma, new SensitiveDataSanitizer());

    await service.findOperationLogs({ ...RANGE, module });

    expect(prisma.platformOperationLog.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        module: { in: aliases, mode: 'insensitive' },
      }),
    }));
  });

  it('filters platform login logs by a known reason code', async () => {
    const prisma = {
      platformOperationLog: delegate(), platformLoginLog: delegate(), alertEvent: delegate(),
      apiErrorLog: delegate(), frontendErrorLog: delegate(),
    } as any;
    const service = new PlatformLogsService(prisma, new SensitiveDataSanitizer());

    await service.findLoginLogs({ ...RANGE, reasonCode: 'LOGIN_SUCCESS' });

    expect(prisma.platformLoginLog.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ reasonCode: 'LOGIN_SUCCESS' }),
    }));
  });

  it('merges backend and frontend platform errors without exposing tenant errors', async () => {
    const backend = {
      id: 2,
      createdAt: new Date('2026-07-31T00:00:00Z'),
      internalCredential: 'must-not-leak',
      requestBody: '{"password":"must-not-leak"}',
    };
    const frontend = { id: 3, createdAt: new Date('2026-07-30T00:00:00Z') };
    const prisma = {
      platformOperationLog: delegate(), platformLoginLog: delegate(), alertEvent: delegate(),
      apiErrorLog: delegate([backend]), frontendErrorLog: delegate([frontend]),
    } as any;
    const service = new PlatformLogsService(prisma, new SensitiveDataSanitizer());

    const result = await service.findErrors(RANGE);

    expect(result.list).toEqual([
      expect.objectContaining({ id: 2, source: 'backend' }),
      expect.objectContaining({ id: 3, source: 'frontend' }),
    ]);
    expect(result.list[0]).not.toHaveProperty('internalCredential');
    expect(result.list[0]).not.toHaveProperty('requestBody');
    expect(result.total).toBe(2);
    for (const model of [prisma.apiErrorLog, prisma.frontendErrorLog]) {
      expect(model.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({
          actorDomain: { in: ['PLATFORM', 'SYSTEM', 'ANONYMOUS'] },
          tenantId: null,
        }),
      }));
    }
  });

  it('lists infrastructure alerts while excluding every tenant row', async () => {
    const prisma = {
      platformOperationLog: delegate(), platformLoginLog: delegate(),
      apiErrorLog: delegate(), frontendErrorLog: delegate(), alertEvent: delegate([{ id: 8 }]),
    } as any;
    const service = new PlatformLogsService(prisma, new SensitiveDataSanitizer());

    await service.findAlerts(RANGE);

    expect(prisma.alertEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        actorDomain: { in: ['PLATFORM', 'SYSTEM', 'ANONYMOUS'] },
        tenantId: null,
      }),
    }));
  });

  it.each([
    ['findOperationLog', 'platformOperationLog'],
    ['findLoginLog', 'platformLoginLog'],
  ] as const)('%s scopes detail to the platform domain', async (method, model) => {
    const prisma = {
      platformOperationLog: delegate([{ id: 4 }]), platformLoginLog: delegate([{ id: 4 }]),
      apiErrorLog: delegate(), frontendErrorLog: delegate(), alertEvent: delegate([{ id: 4 }]),
    } as any;
    prisma[model].findFirst = jest.fn().mockResolvedValue({ id: 4 });
    const service = new PlatformLogsService(prisma, new SensitiveDataSanitizer());

    await (service[method] as any)(4);

    expect(prisma[model].findFirst).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: 4, actorDomain: 'PLATFORM' }),
    });
  });

  it.each([
    ['findAlert', 'alertEvent', []],
    ['findError', 'apiErrorLog', ['backend']],
  ] as const)('%s permits non-tenant infrastructure detail but never tenant detail', async (method, model, prefix) => {
    const prisma = {
      platformOperationLog: delegate(), platformLoginLog: delegate(),
      apiErrorLog: delegate(), frontendErrorLog: delegate(), alertEvent: delegate(),
    } as any;
    prisma[model].findFirst = jest.fn().mockResolvedValue({ id: 4, actorDomain: 'SYSTEM' });
    const service = new PlatformLogsService(prisma, new SensitiveDataSanitizer());

    await (service[method] as any)(...prefix, 4);

    expect(prisma[model].findFirst).toHaveBeenCalledWith({
      where: {
        id: 4,
        tenantId: null,
        actorDomain: { in: ['PLATFORM', 'SYSTEM', 'ANONYMOUS'] },
      },
    });
  });
});

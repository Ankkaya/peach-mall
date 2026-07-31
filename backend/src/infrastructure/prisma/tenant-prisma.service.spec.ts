import { BadRequestException } from '@nestjs/common';
import { TenantPrismaService } from './tenant-prisma.service';

describe('TenantPrismaService', () => {
  it('runs delegate calls through the real Prisma query extension', async () => {
    const baseQuery = jest.fn(async (args) => args);
    const prisma: { $extends: jest.Mock } = {
      $extends: jest.fn((extensionOrConfig) => {
        if (typeof extensionOrConfig === 'function') {
          return extensionOrConfig(prisma);
        }

        const intercept = extensionOrConfig.query.$allModels.$allOperations;
        return {
          user: {
            findMany: (args: Record<string, unknown>) =>
              intercept({
                model: 'User',
                operation: 'findMany',
                args,
                query: baseQuery,
              }),
            update: (args: Record<string, unknown>) =>
              intercept({
                model: 'User',
                operation: 'update',
                args,
                query: baseQuery,
              }),
          },
        };
      }),
    };
    const tenantContext = {
      requireTenantId: jest.fn(() => 5),
    };
    const relationPolicy = { validate: jest.fn() };
    const service = new TenantPrismaService(
      prisma as never,
      tenantContext as never,
      relationPolicy as never,
    );

    await service.user.findMany({
      where: { OR: [{ username: 'admin' }, { email: 'admin@example.com' }] },
    });

    expect(baseQuery).toHaveBeenCalledWith({
      where: {
        AND: [
          { tenantId: 5 },
          { OR: [{ username: 'admin' }, { email: 'admin@example.com' }] },
        ],
      },
    });
    expect(tenantContext.requireTenantId).toHaveBeenCalledTimes(1);
    expect(relationPolicy.validate).toHaveBeenCalledWith({
      model: 'User',
      operation: 'findMany',
      args: {
        where: {
          AND: [
            { tenantId: 5 },
            { OR: [{ username: 'admin' }, { email: 'admin@example.com' }] },
          ],
        },
      },
      tenantId: 5,
    });

    relationPolicy.validate.mockRejectedValueOnce(
      new BadRequestException('关联数据不存在或不属于当前租户'),
    );
    await expect(
      service.user.update({
        where: { id: 1 },
        data: { roles: { connect: { id: 2 } } },
      }),
    ).rejects.toThrow('关联数据不存在或不属于当前租户');
    expect(baseQuery).toHaveBeenCalledTimes(1);
  });

  it('exposes scoped tenant delegates and helpers without exposing platform or raw delegates', () => {
    const scopedClient = {
      user: { findMany: jest.fn() },
      role: { findMany: jest.fn() },
      menu: { findMany: jest.fn() },
      systemSetting: { findMany: jest.fn() },
      dictionaryType: { findMany: jest.fn() },
      dictionaryItem: { findMany: jest.fn() },
      operationLog: { findMany: jest.fn() },
      loginLog: { findMany: jest.fn() },
      uploadRecord: { findMany: jest.fn() },
    };
    const prisma = {
      $extends: jest.fn(() => scopedClient),
    };
    const tenantContext = {
      requireTenantId: jest.fn(() => 5),
    };

    const service = new TenantPrismaService(
      prisma as never,
      tenantContext as never,
      { validate: jest.fn() } as never,
    );

    expect(prisma.$extends).toHaveBeenCalledTimes(1);
    expect(service.user).toBe(scopedClient.user);
    expect(service.role).toBe(scopedClient.role);
    expect(service.uploadRecord).toBe(scopedClient.uploadRecord);
    expect(service.requireTenantId()).toBe(5);
    expect(service.withTenantWhere({ id: 2 })).toEqual({ id: 2, tenantId: 5 });
    expect(service.withTenantData({ name: 'test' })).toEqual({ name: 'test', tenantId: 5 });
    expect(service.withTenantCreateManyData([{ name: 'one' }, { name: 'two' }])).toEqual([
      { name: 'one', tenantId: 5 },
      { name: 'two', tenantId: 5 },
    ]);
    expect((service as unknown as Record<string, unknown>).tenant).toBeUndefined();
    expect((service as unknown as Record<string, unknown>).tenantSubscription).toBeUndefined();
    expect((service as unknown as Record<string, unknown>).$queryRaw).toBeUndefined();
  });

  it('rejects mismatched tenant IDs through compatibility helpers', () => {
    const service = new TenantPrismaService(
      { $extends: jest.fn(() => ({})) } as never,
      { requireTenantId: jest.fn(() => 5) } as never,
      { validate: jest.fn() } as never,
    );

    expect(() => service.withTenantWhere({ tenantId: 6 })).toThrow('请求租户与数据租户不一致');
    expect(() => service.withTenantData({ tenantId: 6 })).toThrow('请求租户与数据租户不一致');
    expect(() => service.withTenantCreateManyData([{ tenantId: 5 }, { tenantId: 6 }])).toThrow(
      '请求租户与数据租户不一致',
    );
  });

  it('runs tenant transactions through the scoped extension without exposing raw clients', async () => {
    const transaction = {
      user: { update: jest.fn() },
      role: { findFirst: jest.fn() },
      tenantMenuGrant: { count: jest.fn() },
      roleMenuGrant: { deleteMany: jest.fn() },
      auditOutbox: { create: jest.fn() },
    };
    const scopedClient = {
      $transaction: jest.fn((callback) => callback(transaction)),
    };
    const tenantContext = { requireTenantId: jest.fn(() => 5) };
    const service = new TenantPrismaService(
      { $extends: jest.fn(() => scopedClient) } as never,
      tenantContext as never,
      { validate: jest.fn() } as never,
    );

    await service.runInTransaction(async (tx) => {
      expect(tx).toBe(transaction);
      expect((tx as unknown as Record<string, unknown>).tenant).toBeUndefined();
      expect((tx as unknown as Record<string, unknown>).platformUser).toBeUndefined();
      expect((tx as unknown as Record<string, unknown>).$queryRaw).toBeUndefined();
    });

    expect(scopedClient.$transaction).toHaveBeenCalledTimes(1);
    expect(tenantContext.requireTenantId).toHaveBeenCalledTimes(2);
  });

  it('exposes only semantic log and staging delegates to the restore transaction callback', async () => {
    const transaction = {
      operationLog: { upsert: jest.fn() },
      loginLog: { upsert: jest.fn() },
      logArchiveRestoreStage: { findMany: jest.fn(), updateMany: jest.fn() },
      user: { findMany: jest.fn() },
      $queryRaw: jest.fn(),
    };
    const scopedClient = { $transaction: jest.fn((callback) => callback(transaction)) };
    const service = new TenantPrismaService(
      { $extends: jest.fn(() => scopedClient) } as never,
      { requireTenantId: jest.fn(() => 5) } as never,
      { validate: jest.fn() } as never,
    );
    await service.runLogRestoreTransaction(async (tx) => {
      expect(tx.operationLog).toBe(transaction.operationLog);
      expect(tx.loginLog).toBe(transaction.loginLog);
      expect(tx.logArchiveRestoreStage).toBe(transaction.logArchiveRestoreStage);
      expect((tx as any).user).toBeUndefined();
      expect((tx as any).$queryRaw).toBeUndefined();
    });
  });
});

import { BadRequestException } from '@nestjs/common';
import { PlatformOperationAction } from '@prisma/client';
import {
  PlatformPrismaService,
  type PlatformTenantBypassClient,
} from './platform-prisma.service';

describe('PlatformPrismaService', () => {
  function createService() {
    const transactionClient = {
      platformUser: { findFirst: jest.fn() },
      tenant: { findMany: jest.fn() },
      user: { findMany: jest.fn() },
      role: {},
      menu: {},
      dictionaryType: {},
      dictionaryItem: {},
      systemSetting: {},
      tenantSubscription: {},
      auditOutbox: { create: jest.fn() },
      platformOperationLog: { upsert: jest.fn() },
      platformLoginLog: { upsert: jest.fn() },
      logArchiveRestoreStage: { findMany: jest.fn(), updateMany: jest.fn() },
    };
    const prisma = {
      platformUser: { findFirst: jest.fn() },
      saasPlan: { findMany: jest.fn() },
      tenantSubscription: { findFirst: jest.fn() },
      platformOperationLog: {
        create: jest.fn().mockResolvedValue({ id: 91 }),
        update: jest.fn().mockResolvedValue({ id: 91 }),
      },
      tenant: { findMany: jest.fn().mockResolvedValue([{ id: 1 }]) },
      user: { findMany: jest.fn() },
      role: {},
      menu: {},
      dictionaryType: {},
      dictionaryItem: {},
      systemSetting: {},
      $transaction: jest.fn(async (callback) => callback(transactionClient)),
    };
    return { service: new PlatformPrismaService(prisma as never), prisma, transactionClient };
  }

  it('exposes only platform-owned delegates directly', () => {
    const { service, prisma } = createService();

    expect(service.platformUser).toBe(prisma.platformUser);
    expect(service.saasPlan).toBe(prisma.saasPlan);
    expect(service.tenantSubscription).toBe(prisma.tenantSubscription);
    expect(service.platformOperationLog).toBe(prisma.platformOperationLog);
    expect((service as unknown as Record<string, unknown>).tenant).toBeUndefined();
    expect((service as unknown as Record<string, unknown>).user).toBeUndefined();
    expect((service as unknown as Record<string, unknown>).$queryRaw).toBeUndefined();
  });

  it('exposes only platform semantic logs and staging in restore transactions', async () => {
    const { service, transactionClient } = createService();
    await service.runLogRestoreTransaction(async (tx) => {
      expect(tx.platformOperationLog).toBe(transactionClient.platformOperationLog);
      expect(tx.platformLoginLog).toBe(transactionClient.platformLoginLog);
      expect(tx.logArchiveRestoreStage).toBe(transactionClient.logArchiveRestoreStage);
      expect((tx as any).platformUser).toBeUndefined();
      expect((tx as any).$queryRaw).toBeUndefined();
    });
  });

  it.each([
    { caller: '', reason: 'reason', affectedModels: ['Tenant'] },
    { caller: 'caller', reason: '', affectedModels: ['Tenant'] },
    { caller: 'caller', reason: 'reason', affectedModels: [] },
    { caller: 12, reason: 'reason', affectedModels: ['Tenant'] },
  ])('rejects incomplete bypass metadata before writing audit', async (metadata) => {
    const { service, prisma } = createService();
    const callback = jest.fn();

    await expect(service.runWithTenantBypass(metadata as never, callback)).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.platformOperationLog.create).not.toHaveBeenCalled();
    expect(callback).not.toHaveBeenCalled();
  });

  it.each([
    {
      metadata: { caller: 'caller with spaces', reason: 'reason', affectedModels: ['Tenant'] },
      message: '稳定的程序标识',
    },
    {
      metadata: { caller: 'caller', reason: 'reason', affectedModels: ['NotAModel'] },
      message: '未授权的影响模型',
    },
    {
      metadata: {
        caller: 'caller',
        reason: 'reason',
        affectedModels: ['Tenant'],
        correlationId: 'unsafe correlation id',
      },
      message: '关联 ID 格式无效',
    },
  ])('rejects unsafe bypass metadata before writing audit', async ({ metadata, message }) => {
    const { service, prisma } = createService();
    const callback = jest.fn();

    await expect(service.runWithTenantBypass(metadata, callback)).rejects.toThrow(message);
    expect(prisma.platformOperationLog.create).not.toHaveBeenCalled();
    expect(callback).not.toHaveBeenCalled();
  });

  it('does not execute the bypass when the initial audit cannot be created', async () => {
    const { service, prisma } = createService();
    prisma.platformOperationLog.create.mockRejectedValueOnce(new Error('audit unavailable'));
    const callback = jest.fn();

    await expect(
      service.runWithTenantBypass(
        { caller: 'SaasTenantsService.findAll', reason: 'List tenants', affectedModels: ['Tenant'] },
        callback,
      ),
    ).rejects.toThrow('audit unavailable');
    expect(callback).not.toHaveBeenCalled();
  });

  it('creates and finalizes a successful bypass audit without query arguments', async () => {
    const { service, prisma } = createService();

    const result = await service.runWithTenantBypass(
      {
        caller: ' SaasTenantsService.findAll ',
        reason: ' List tenants ',
        affectedModels: ['Tenant', 'Tenant'],
        correlationId: ' correlation-1 ',
      },
      (client) => client.tenant.findMany({ where: { code: 'not-audited' } }),
    );

    expect(result).toEqual([{ id: 1 }]);
    expect(prisma.platformOperationLog.create).toHaveBeenCalledWith({
      data: {
        action: PlatformOperationAction.OTHER,
        module: 'tenant-bypass',
        semanticAction: 'TENANT_BYPASS',
        source: 'SaasTenantsService.findAll',
        targetType: 'Tenant',
        targetId: 'correlation-1',
        description: 'SaasTenantsService.findAll: List tenants',
        requestBody: JSON.stringify({
          caller: 'SaasTenantsService.findAll',
          reason: 'List tenants',
          affectedModels: ['Tenant'],
          correlationId: 'correlation-1',
        }),
        success: false,
      },
    });
    expect(prisma.platformOperationLog.update).toHaveBeenCalledWith({
      where: { id: 91 },
      data: { success: true, error: null },
    });
    expect(prisma.platformOperationLog.create.mock.calls[0][0].data.requestBody).not.toContain(
      'not-audited',
    );
  });

  it('records only the error type and rethrows the original callback error', async () => {
    const { service, prisma } = createService();
    const error = new Error('password=secret');

    await expect(
      service.runWithTenantBypass(
        { caller: 'test', reason: 'failure', affectedModels: ['Tenant'] },
        async () => {
          throw error;
        },
      ),
    ).rejects.toBe(error);
    expect(prisma.platformOperationLog.update).toHaveBeenCalledWith({
      where: { id: 91 },
      data: { success: false, error: 'Error' },
    });
  });

  it('generates one correlation ID when metadata omits it', async () => {
    const { service, prisma } = createService();

    await service.runWithTenantBypass(
      { caller: 'test.generatedId', reason: 'Verify generated audit identity', affectedModels: ['Tenant'] },
      async () => undefined,
    );

    const data = prisma.platformOperationLog.create.mock.calls[0][0].data;
    expect(data.targetId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(JSON.parse(data.requestBody).correlationId).toBe(data.targetId);
  });

  it('normalizes control characters in the reason before persisting metadata', async () => {
    const { service, prisma } = createService();

    await service.runWithTenantBypass(
      { caller: 'test.sanitize', reason: 'first\nsecond\tthird', affectedModels: ['Tenant'] },
      async () => undefined,
    );

    const data = prisma.platformOperationLog.create.mock.calls[0][0].data;
    expect(data.description).toBe('test.sanitize: first second third');
    expect(JSON.parse(data.requestBody).reason).toBe('first second third');
  });

  it('rejects access to a model omitted from affectedModels', async () => {
    const { service, prisma } = createService();

    await expect(
      service.runWithTenantBypass(
        { caller: 'test.modelScope', reason: 'Verify model-scoped bypass', affectedModels: ['Tenant'] },
        (client) => client.user.findMany(),
      ),
    ).rejects.toThrow('租户绕过未声明影响模型: User');
    expect(prisma.user.findMany).not.toHaveBeenCalled();
    expect(prisma.platformOperationLog.update).toHaveBeenCalledWith({
      where: { id: 91 },
      data: { success: false, error: 'BadRequestException' },
    });
  });

  it('supports guarded transactions and rejects a retained client after the callback', async () => {
    const { service, prisma, transactionClient } = createService();
    let retainedClient: PlatformTenantBypassClient | undefined;

    await service.runWithTenantBypass(
      { caller: 'bootstrap', reason: 'Create tenant defaults', affectedModels: ['Tenant', 'User'] },
      async (client) => {
        expect((client as unknown as Record<string, unknown>).auditOutbox).toBeUndefined();
        retainedClient = client;
        await client.$transaction(async (transaction) => {
          expect(transaction.auditOutbox).toBe(transactionClient.auditOutbox);
          await transaction.tenant.findMany();
        });
      },
    );

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(transactionClient.tenant.findMany).toHaveBeenCalledTimes(1);
    expect(() => retainedClient?.tenant.findMany()).toThrow(
      '租户绕过客户端只能在已审计回调内使用',
    );
  });

  it('exposes only platformUser and auditOutbox in a platform transaction callback', async () => {
    const { service, transactionClient } = createService();

    await service.runInTransaction(async (transaction) => {
      expect(transaction.platformUser).toBe(transactionClient.platformUser);
      expect(transaction.auditOutbox).toBe(transactionClient.auditOutbox);
      expect((transaction as unknown as Record<string, unknown>).tenant).toBeUndefined();
      expect((transaction as unknown as Record<string, unknown>).$queryRaw).toBeUndefined();
    });
  });
});

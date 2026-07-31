import { ConflictException } from '@nestjs/common';
import { TenantAdminsService } from './tenant-admins.service';

describe('TenantAdminsService', () => {
  const admin = {
    id: 10,
    tenantId: 7,
    username: 'admin',
    password: 'hash',
    name: 'Admin',
    email: null,
    isEnabled: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  };

  const createService = () => {
    const state = { password: admin.password, isEnabled: admin.isEnabled };
    const client: any = {
      tenant: { findFirst: jest.fn().mockResolvedValue({ id: 7 }) },
      user: {
        findFirst: jest.fn().mockResolvedValue(admin),
        findMany: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(async ({ data }) => {
          if (data.password) state.password = data.password;
          if (data.isEnabled !== undefined) state.isEnabled = data.isEnabled;
          return { ...admin, ...data };
        }),
      },
      role: { findFirst: jest.fn() },
      auditOutbox: { create: jest.fn() },
    };
    client.$transaction = jest.fn(async (callback) => {
      const snapshot = { ...state };
      try { return await callback(client); } catch (error) { Object.assign(state, snapshot); throw error; }
    });
    const prisma = {
      runWithTenantBypass: jest.fn((_metadata, callback) => callback(client)),
      tenantSubscription: { findFirst: jest.fn() },
    };
    const redis = { deleteUserTokens: jest.fn() };
    const outbox = { append: jest.fn().mockResolvedValue(undefined) };
    const factory = { create: jest.fn((input, metadata) => ({ ...input, ...metadata })) };
    return {
      service: new (TenantAdminsService as any)(prisma, redis, outbox, factory) as TenantAdminsService,
      prisma,
      client,
      redis,
      outbox,
      factory,
      state,
    };
  };

  it('uses audited tenant bypass metadata for administrator lists', async () => {
    const { service, prisma, client } = createService();
    client.user.findMany.mockResolvedValue([admin]);

    const result = await service.findAll(7);

    expect(result[0]).not.toHaveProperty('password');
    expect(prisma.runWithTenantBypass).toHaveBeenCalledWith(
      expect.objectContaining({
        caller: 'TenantAdminsService.findAll',
        affectedModels: ['Tenant', 'User', 'Role'],
        correlationId: 'tenant-7',
      }),
      expect.any(Function),
    );
  });

  it('rejects disabling the last enabled tenant administrator', async () => {
    const { service, client } = createService();
    client.user.count.mockResolvedValue(0);

    await expect(service.update(7, 10, { isEnabled: false }))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('invalidates tenant sessions after a password reset', async () => {
    const { service, client, redis, outbox, factory } = createService();
    await service.resetPassword(7, 10, 'newpass123');

    expect(redis.deleteUserTokens).toHaveBeenCalledWith(7, 10);
    expect(outbox.append).toHaveBeenCalledWith(client, expect.objectContaining({
      semanticAction: 'TENANT_BYPASS',
      actorDomain: 'PLATFORM',
    }));
    expect(JSON.stringify(factory.create.mock.calls[0][0])).not.toContain('newpass123');
    expect(JSON.stringify(factory.create.mock.calls[0][0])).not.toMatch(/\$2[aby]\$/);
  });

  it('rolls back a cross-tenant password reset when TENANT_BYPASS outbox append fails', async () => {
    const { service, outbox, state, redis } = createService();
    outbox.append.mockRejectedValueOnce(new Error('outbox unavailable'));

    await expect(service.resetPassword(7, 10, 'newpass123')).rejects.toThrow(
      'outbox unavailable',
    );
    expect(state.password).toBe('hash');
    expect(redis.deleteUserTokens).not.toHaveBeenCalled();
  });
});

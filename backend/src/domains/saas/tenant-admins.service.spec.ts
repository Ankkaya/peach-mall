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
    const client: any = {
      tenant: { findFirst: jest.fn().mockResolvedValue({ id: 7 }) },
      user: {
        findFirst: jest.fn().mockResolvedValue(admin),
        findMany: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      role: { findFirst: jest.fn() },
    };
    client.$transaction = jest.fn((callback) => callback(client));
    const prisma = {
      runWithTenantBypass: jest.fn((_metadata, callback) => callback(client)),
      tenantSubscription: { findFirst: jest.fn() },
    };
    const redis = { deleteUserTokens: jest.fn() };
    return {
      service: new TenantAdminsService(prisma as any, redis as any),
      prisma,
      client,
      redis,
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
    const { service, client, redis } = createService();
    client.user.update.mockResolvedValue(admin);

    await service.resetPassword(7, 10, 'newpass123');

    expect(redis.deleteUserTokens).toHaveBeenCalledWith(7, 10);
  });
});

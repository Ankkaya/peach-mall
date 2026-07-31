import { UsersService } from './users.service';
import * as bcrypt from 'bcrypt';

describe('UsersService.update avatarUrl', () => {
  const now = new Date('2026-05-18T00:00:00.000Z');
  const role = {
    id: 1,
    name: '管理员',
    code: 'admin',
    description: null,
    createdAt: now,
    updatedAt: now,
  };

  function createService() {
    const prisma = {
      requireTenantId: jest.fn().mockReturnValue(1),
      withTenantWhere: jest.fn((where = {}) => ({ ...where, tenantId: 1 })),
      withTenantData: jest.fn((data) => ({ ...data, tenantId: 1 })),
      getTenantOwnerId: jest.fn().mockResolvedValue(null),
      user: {
        create: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      role: { findFirst: jest.fn() },
    };
    const quota = {
      assertCanCreateUser: jest.fn().mockResolvedValue(undefined),
    };

    const service = new UsersService(prisma as any, {} as any, quota as any);

    return { service, prisma, quota };
  }

  it('persists avatarUrl when creating a user', async () => {
    const { service, prisma, quota } = createService();
    const hashSpy = jest.spyOn(bcrypt, 'hash').mockResolvedValue('hashed-password' as never);
    prisma.user.findFirst.mockResolvedValue(null);
    prisma.user.create.mockResolvedValueOnce({
      id: 1,
      username: 'avatar-user',
      email: 'avatar@example.com',
      name: '头像用户',
      avatarUrl: 'http://example.com/avatar.png',
      createdAt: now,
      updatedAt: now,
    });

    const result = await service.create({
      username: 'avatar-user',
      password: 'plain-password',
      email: 'avatar@example.com',
      name: '头像用户',
      avatarUrl: 'http://example.com/avatar.png',
    });

    expect(quota.assertCanCreateUser).toHaveBeenCalledTimes(1);
    expect(prisma.user.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        username: 'avatar-user',
        password: 'hashed-password',
        avatarUrl: 'http://example.com/avatar.png',
        tenantId: 1,
      }),
    });
    expect(result.avatarUrl).toBe('http://example.com/avatar.png');

    hashSpy.mockRestore();
  });

  it('checks the tenant user-count quota before creating a user', async () => {
    const { service, prisma, quota } = createService();
    quota.assertCanCreateUser.mockRejectedValueOnce(new Error('quota exceeded'));

    await expect(service.create({
      username: 'quota-user',
      password: 'plain-password',
    })).rejects.toThrow('quota exceeded');
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('persists avatarUrl when updating a user profile', async () => {
    const { service, prisma } = createService();
    prisma.user.findFirst.mockResolvedValueOnce({
      id: 1,
      email: 'old@example.com',
      deletedAt: null,
    });
    prisma.user.update.mockResolvedValueOnce({
      id: 1,
      username: 'admin',
      email: 'admin@example.com',
      name: '管理员',
      avatarUrl: 'http://example.com/avatar.png',
      createdAt: now,
      updatedAt: now,
      roles: [role],
    });

    const result = await service.update(1, {
      email: 'admin@example.com',
      name: '管理员',
      avatarUrl: 'http://example.com/avatar.png',
    });

    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 1, tenantId: 1 },
      data: expect.objectContaining({
        email: 'admin@example.com',
        name: '管理员',
        avatarUrl: 'http://example.com/avatar.png',
      }),
      include: {
        roles: {
          where: { tenantId: 1, deletedAt: null },
        },
      },
    });
    expect(result).toMatchObject({
      id: 1,
      avatarUrl: 'http://example.com/avatar.png',
      roles: [{ code: 'admin' }],
    });
  });

  it('allows clearing avatarUrl with null', async () => {
    const { service, prisma } = createService();
    prisma.user.findFirst.mockResolvedValueOnce({
      id: 1,
      email: 'admin@example.com',
      deletedAt: null,
    });
    prisma.user.update.mockResolvedValueOnce({
      id: 1,
      username: 'admin',
      email: 'admin@example.com',
      name: '管理员',
      avatarUrl: null,
      createdAt: now,
      updatedAt: now,
      roles: [role],
    });

    const result = await service.update(1, {
      avatarUrl: null,
    });

    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 1, tenantId: 1 },
      data: expect.objectContaining({
        avatarUrl: null,
      }),
      include: {
        roles: {
          where: { tenantId: 1, deletedAt: null },
        },
      },
    });
    expect(result.avatarUrl).toBeNull();
  });

  it('rejects deleting the tenant owner', async () => {
    const { service, prisma } = createService();
    prisma.getTenantOwnerId.mockResolvedValue(7);

    await expect(service.remove(7)).rejects.toThrow('租户所有者不能删除');
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('rejects a batch containing the tenant owner', async () => {
    const { service, prisma } = createService();
    prisma.getTenantOwnerId.mockResolvedValue(7);

    await expect(service.removeMany([3, 7, 9])).rejects.toThrow('租户所有者不能删除');
    expect(prisma.user.findMany).not.toHaveBeenCalled();
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
  });

  it('rejects assigning roles to the tenant owner', async () => {
    const { service, prisma } = createService();
    prisma.getTenantOwnerId.mockResolvedValue(7);

    await expect(service.assignRoles(7, [1, 2])).rejects.toThrow(
      '租户所有者禁止重新分配角色',
    );
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
});

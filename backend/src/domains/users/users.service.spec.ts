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
    const state = { password: 'old-hash', roleIds: [1] };
    const tx = {
      user: {
        findFirst: jest.fn(),
        update: jest.fn(async (args) => {
          if (args.data.password) state.password = args.data.password;
          if (args.data.roles?.set) state.roleIds = args.data.roles.set.map((role) => role.id);
          return {
            id: args.where.id,
            username: 'admin',
            email: args.data.email ?? null,
            name: args.data.name ?? 'Operator',
            avatarUrl: args.data.avatarUrl ?? null,
            isEnabled: true,
            createdAt: now,
            updatedAt: now,
            roles: args.data.roles?.set?.map(({ id }) => ({ ...role, id })) ?? [role],
          };
        }),
      },
      auditOutbox: { create: jest.fn() },
    };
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
      runInTransaction: jest.fn(async (callback) => {
        const snapshot = structuredClone(state);
        try {
          return await callback(tx);
        } catch (error) {
          Object.assign(state, snapshot);
          throw error;
        }
      }),
    };
    const quota = {
      assertCanCreateUser: jest.fn().mockResolvedValue(undefined),
    };

    const outbox = { append: jest.fn().mockResolvedValue(undefined) };
    const eventFactory = { create: jest.fn((input, metadata) => ({ ...input, ...metadata })) };
    const service = new (UsersService as any)(
      prisma,
      {} as any,
      quota,
      outbox,
      eventFactory,
    ) as UsersService;

    return { service, prisma, quota, tx, outbox, eventFactory, state };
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

  it('allows authentication to classify a disabled account without crossing tenant scope', async () => {
    const { service, prisma } = createService();
    prisma.user.findFirst.mockResolvedValueOnce({
      id: 7,
      username: 'disabled',
      password: 'hash',
      isEnabled: false,
    });

    await expect(service.findForAuthentication('disabled')).resolves.toMatchObject({
      id: 7,
      isEnabled: false,
    });
    expect(prisma.user.findFirst).toHaveBeenCalledWith({
      where: { username: 'disabled', deletedAt: null, tenantId: 1 },
    });
  });

  it('persists avatarUrl when updating a user profile', async () => {
    const { service, tx } = createService();
    tx.user.findFirst.mockResolvedValueOnce({
      id: 1,
      email: 'old@example.com',
      deletedAt: null,
    });
    const result = await service.update(1, {
      email: 'admin@example.com',
      name: '管理员',
      avatarUrl: 'http://example.com/avatar.png',
    });

    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: expect.objectContaining({
        email: 'admin@example.com',
        name: '管理员',
        avatarUrl: 'http://example.com/avatar.png',
      }),
      include: {
        roles: {
          where: { deletedAt: null },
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
    const { service, tx } = createService();
    tx.user.findFirst.mockResolvedValueOnce({
      id: 1,
      email: 'admin@example.com',
      deletedAt: null,
    });
    const result = await service.update(1, {
      avatarUrl: null,
    });

    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: expect.objectContaining({
        avatarUrl: null,
      }),
      include: {
        roles: {
          where: { deletedAt: null },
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

  it('resets a password and appends RESET_PASSWORD in the same transaction without password material', async () => {
    const { service, prisma, tx, outbox, eventFactory } = createService();
    tx.user.findFirst.mockResolvedValue({ id: 7, username: 'operator', roles: [role] });

    await service.resetPassword(7, 'new-secret-password');

    expect(prisma.runInTransaction).toHaveBeenCalledTimes(1);
    expect(outbox.append).toHaveBeenCalledWith(tx, expect.objectContaining({
      semanticAction: 'RESET_PASSWORD',
    }));
    const factoryInput = eventFactory.create.mock.calls[0][0];
    expect(JSON.stringify(factoryInput)).not.toContain('new-secret-password');
    expect(JSON.stringify(factoryInput)).not.toContain('hashed-password');
  });

  it('rolls back a password reset when the critical outbox append fails', async () => {
    const { service, tx, outbox, state } = createService();
    tx.user.findFirst.mockResolvedValue({ id: 7, username: 'operator', roles: [role] });
    outbox.append.mockRejectedValueOnce(new Error('outbox unavailable'));

    await expect(service.resetPassword(7, 'new-secret-password')).rejects.toThrow(
      'outbox unavailable',
    );

    expect(state.password).toBe('old-hash');
  });

  it('cannot bypass RESET_PASSWORD audit through the generic update method', async () => {
    const { service, tx, outbox, eventFactory } = createService();
    const passwordCanary = ['generic-update', 'password-canary'].join('-');
    tx.user.findFirst.mockResolvedValue({ id: 7, username: 'operator', password: 'old-hash' });

    await service.update(7, { password: passwordCanary });

    expect(outbox.append).toHaveBeenCalledWith(tx, expect.objectContaining({
      semanticAction: 'RESET_PASSWORD',
    }));
    const factoryInput = eventFactory.create.mock.calls[0][0];
    expect(JSON.stringify(factoryInput)).not.toContain(passwordCanary);
    expect(JSON.stringify(factoryInput)).not.toMatch(/\$2[aby]\$/);
  });

  it('assigns roles with an ASSIGN_ROLES outbox event scoped to the current tenant', async () => {
    const { service, prisma, tx, outbox, eventFactory } = createService();
    prisma.getTenantOwnerId.mockResolvedValue(null);
    tx.user.findFirst.mockResolvedValue({ id: 7, username: 'operator', roles: [{ id: 1 }] });

    await service.assignRoles(7, [2, 3]);

    expect(outbox.append).toHaveBeenCalledWith(tx, expect.objectContaining({
      semanticAction: 'ASSIGN_ROLES',
      tenantId: 1,
    }));
    expect(eventFactory.create).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 1 }),
      expect.objectContaining({ semanticAction: 'ASSIGN_ROLES' }),
    );
  });
});

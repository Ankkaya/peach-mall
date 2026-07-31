import { ConflictException, ForbiddenException } from '@nestjs/common';
import { PlatformAccountsService } from './platform-accounts.service';

describe('PlatformAccountsService', () => {
  const superActor = { userId: 2, isSuperAdmin: true, permissions: ['platform:*'] };
  const account = {
    id: 1,
    username: 'platform_admin',
    password: 'hash',
    name: 'Platform Admin',
    email: 'admin@example.com',
    isEnabled: true,
    isSuperAdmin: true,
    permissions: ['platform:*'],
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  };

  const createService = () => {
    const state = { password: account.password };
    const order: string[] = [];
    const tx = {
      platformUser: {
        findFirst: jest.fn().mockResolvedValue(account),
        create: jest.fn(),
        count: jest.fn().mockResolvedValue(1),
        update: jest.fn(async ({ data }) => {
          if (data.password) state.password = data.password;
          return { ...account, ...data };
        }),
      },
      auditOutbox: { create: jest.fn() },
    };
    const prisma = {
      platformUser: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        count: jest.fn(),
      },
      runInTransaction: jest.fn(async (callback) => {
        const snapshot = { ...state };
        try {
          const result = await callback(tx);
          order.push('commit');
          return result;
        } catch (error) { Object.assign(state, snapshot); throw error; }
      }),
    };
    const redis = { deletePlatformUserTokens: jest.fn(async () => { order.push('tokens'); }) };
    const outbox = { append: jest.fn(async () => { order.push('outbox'); }) };
    const factory = { create: jest.fn((input, metadata) => ({ ...input, ...metadata })) };
    return {
      service: new (PlatformAccountsService as any)(prisma, redis, outbox, factory) as PlatformAccountsService,
      prisma,
      redis,
      tx,
      outbox,
      factory,
      state,
      order,
    };
  };

  it('never returns password hashes from the list', async () => {
    const { service, prisma } = createService();
    prisma.platformUser.findMany.mockResolvedValue([account]);

    const result = await service.findAll();

    expect(result[0]).not.toHaveProperty('password');
    expect(result[0]).not.toHaveProperty('deletedAt');
    expect(result[0].permissions).toEqual(['platform:*']);
  });

  it('rejects disabling the current platform account', async () => {
    const { service, prisma } = createService();
    prisma.platformUser.findFirst.mockResolvedValue(account);

    await expect(service.update(1, { ...superActor, userId: 1 }, { isEnabled: false }))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('protects the last enabled super administrator', async () => {
    const { service, tx } = createService();
    tx.platformUser.count.mockResolvedValue(0);

    await expect(service.update(1, superActor, { isSuperAdmin: false }))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('invalidates sessions when permissions change', async () => {
    const { service, redis, outbox, order } = createService();

    await service.update(1, superActor, { permissions: ['platform:tenant:view'] });

    expect(redis.deletePlatformUserTokens).toHaveBeenCalledWith(1);
    expect(outbox.append).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      semanticAction: 'UPDATE_PLATFORM_ACCOUNT_PRIVILEGES',
    }));
    expect(order).toEqual(['outbox', 'commit', 'tokens']);
  });

  it('prevents non-super operators from granting privileges they do not have', async () => {
    const { service } = createService();

    await expect(service.create({
      username: 'operator',
      password: 'password123',
      permissions: ['platform:account:delete'],
    }, {
      userId: 3,
      isSuperAdmin: false,
      permissions: ['platform:account:create'],
    })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('resets a platform password with fail-closed RESET_PLATFORM_PASSWORD audit', async () => {
    const { service, tx, outbox, factory } = createService();

    await service.resetPassword(1, 'new-platform-secret', superActor);

    expect(outbox.append).toHaveBeenCalledWith(tx, expect.objectContaining({
      semanticAction: 'RESET_PLATFORM_PASSWORD',
      actorDomain: 'PLATFORM',
    }));
    expect(JSON.stringify(factory.create.mock.calls[0][0])).not.toContain('new-platform-secret');
    expect(JSON.stringify(factory.create.mock.calls[0][0])).not.toMatch(/\$2[aby]\$/);
  });

  it('rolls back a platform password reset when outbox append fails', async () => {
    const { service, outbox, state } = createService();
    outbox.append.mockRejectedValueOnce(new Error('outbox unavailable'));

    await expect(service.resetPassword(1, 'new-platform-secret', superActor))
      .rejects.toThrow('outbox unavailable');
    expect(state.password).toBe('hash');
  });
});

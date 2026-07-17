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
    const prisma = {
      platformUser: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        count: jest.fn(),
      },
    };
    const redis = { deletePlatformUserTokens: jest.fn() };
    return {
      service: new PlatformAccountsService(prisma as any, redis as any),
      prisma,
      redis,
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
    const { service, prisma } = createService();
    prisma.platformUser.findFirst.mockResolvedValue(account);
    prisma.platformUser.count.mockResolvedValue(0);

    await expect(service.update(1, superActor, { isSuperAdmin: false }))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('invalidates sessions when permissions change', async () => {
    const { service, prisma, redis } = createService();
    prisma.platformUser.findFirst.mockResolvedValue(account);
    prisma.platformUser.update.mockResolvedValue({ ...account, permissions: ['platform:tenant:view'] });

    await service.update(1, superActor, { permissions: ['platform:tenant:view'] });

    expect(redis.deletePlatformUserTokens).toHaveBeenCalledWith(1);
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
});

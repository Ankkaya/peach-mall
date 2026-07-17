import { NotFoundException } from '@nestjs/common';
import { SaasMenusService } from './saas-menus.service';

describe('SaasMenusService', () => {
  function createService(parentFound = true) {
    const systemMenu = {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(parentFound ? { id: 2 } : null),
      create: jest.fn().mockResolvedValue({
        id: 10, code: 'business:view', name: '业务菜单', path: '/business',
        parentId: 2, order: 1, hidden: false, type: 'menu',
        isEnabled: true, defaultGranted: true,
      }),
    };
    const prisma = { systemMenu } as any;
    const icons = { resolveIconUrl: jest.fn().mockResolvedValue(null) } as any;
    return { service: new SaasMenusService(prisma, icons), systemMenu };
  }

  it('lists the global system menu catalog directly', async () => {
    const { service, systemMenu } = createService();
    await service.findAll();
    expect(systemMenu.findMany).toHaveBeenCalledWith({
      where: { deletedAt: null },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    });
  });

  it('creates a global menu with a stable code and no tenant id', async () => {
    const { service, systemMenu } = createService();
    await service.create({
      code: 'business:view', name: '业务菜单', path: '/business',
      parentId: 2, order: 1, type: 'menu',
    });
    expect(systemMenu.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        code: 'business:view', name: '业务菜单', parentId: 2,
      }),
    });
    expect(systemMenu.create.mock.calls[0][0].data).not.toHaveProperty('tenantId');
  });

  it('rejects a missing global parent menu', async () => {
    const { service, systemMenu } = createService(false);
    await expect(service.create({
      code: 'business:view', name: '业务菜单', parentId: 99, type: 'menu',
    })).rejects.toBeInstanceOf(NotFoundException);
    expect(systemMenu.create).not.toHaveBeenCalled();
  });
});

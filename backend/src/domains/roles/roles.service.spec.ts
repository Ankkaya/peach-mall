import { RolesService } from './roles.service';

describe('RolesService tenant feature ceiling', () => {
  it('rejects assigning system menus not granted to the tenant', async () => {
    const prisma = {
      role: { findFirst: jest.fn().mockResolvedValue({ id: 1, code: 'operator' }) },
      tenantMenuGrant: { count: jest.fn().mockResolvedValue(1) },
      roleMenuGrant: {
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
      replaceRoleMenuGrants: jest.fn(),
    } as any;
    const service = new RolesService(prisma);

    await expect(service.assignMenus(1, [10, 11])).rejects.toThrow(
      '不能分配租户未开通的功能权限',
    );
    expect(prisma.tenantMenuGrant.count).toHaveBeenCalledWith({
      where: {
        systemMenuId: { in: [10, 11] },
        systemMenu: { is: { deletedAt: null, isEnabled: true } },
      },
    });
    expect(prisma.roleMenuGrant.deleteMany).not.toHaveBeenCalled();
  });
});

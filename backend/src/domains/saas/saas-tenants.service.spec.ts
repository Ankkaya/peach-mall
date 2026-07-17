import { NotFoundException } from '@nestjs/common';
import { SaasTenantsService } from './saas-tenants.service';

describe('SaasTenantsService tenant feature grants', () => {
  function createService() {
    const catalog = [
      { id: 1, parentId: null, name: '系统管理', order: 1 },
      { id: 2, parentId: 1, name: '用户管理', order: 1 },
      { id: 3, parentId: 1, name: '菜单管理', order: 2 },
    ];
    const tx = {
      roleMenuGrant: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      tenantMenuGrant: {
        deleteMany: jest.fn().mockResolvedValue({ count: 3 }),
        createMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
    };
    const prisma = {
      systemMenu: { findMany: jest.fn().mockResolvedValue(catalog) },
      tenant: { findFirst: jest.fn().mockResolvedValue({ id: 1 }) },
      $transaction: jest.fn(async (callback) => callback(tx)),
      runWithTenantBypass: jest.fn(),
    };
    prisma.runWithTenantBypass.mockImplementation((_metadata, callback) => callback(prisma));
    return { service: new SaasTenantsService(prisma as any, {} as any), prisma, tx };
  }

  it('replaces tenant grants and removes revoked role grants atomically', async () => {
    const { service, prisma, tx } = createService();
    const result = await service.updateMenuGrants(1, [2]) as any[];

    expect(tx.roleMenuGrant.deleteMany).toHaveBeenCalledWith({
      where: { tenantId: 1, systemMenuId: { notIn: [1, 2] } },
    });
    expect(tx.tenantMenuGrant.deleteMany).toHaveBeenCalledWith({
      where: { tenantId: 1, systemMenuId: { notIn: [1, 2] } },
    });
    expect(tx.tenantMenuGrant.createMany).toHaveBeenCalledWith({
      data: [
        { tenantId: 1, systemMenuId: 1 },
        { tenantId: 1, systemMenuId: 2 },
      ],
      skipDuplicates: true,
    });
    expect(result[0].isTenantGranted).toBe(true);
    expect(result[0].children?.[1].isTenantGranted).toBe(false);
    expect(prisma.runWithTenantBypass).toHaveBeenCalledWith(
      expect.objectContaining({
        caller: 'SaasTenantsService.updateMenuGrants',
        affectedModels: ['Tenant', 'TenantMenuGrant', 'RoleMenuGrant'],
      }),
      expect.any(Function),
    );
  });

  it('rejects ids outside the active global catalog before bypassing tenant data', async () => {
    const { service, prisma } = createService();
    await expect(service.updateMenuGrants(1, [99])).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.runWithTenantBypass).not.toHaveBeenCalled();
  });
});

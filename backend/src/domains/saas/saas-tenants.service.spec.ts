import { BadRequestException, NotFoundException } from '@nestjs/common';
import { SaasTenantsService } from './saas-tenants.service';

describe('SaasTenantsService tenant feature grants', () => {
  function createService() {
    const state = {
      status: 'ACTIVE',
      isEnabled: true,
      ownerUserId: 10,
      menuIds: [1],
    };
    const catalog = [
      { id: 1, parentId: null, name: '系统管理', order: 1 },
      { id: 2, parentId: 1, name: '用户管理', order: 1 },
      { id: 3, parentId: 1, name: '菜单管理', order: 2 },
    ];
    const tx = {
      tenant: {
        findFirst: jest.fn().mockResolvedValue({
          id: 1, status: 'ACTIVE', isEnabled: true, ownerUserId: 10,
          subscription: { plan: {} },
        }),
        update: jest.fn(async ({ data }) => {
          Object.assign(state, {
            ...(data.status !== undefined ? { status: data.status } : {}),
            ...(data.isEnabled !== undefined ? { isEnabled: data.isEnabled } : {}),
            ...(data.ownerUserId !== undefined ? { ownerUserId: data.ownerUserId } : {}),
          });
          return { id: 1, ...state, subscription: { plan: {} } };
        }),
      },
      user: { findFirst: jest.fn().mockResolvedValue({ id: 11, tenantId: 1 }) },
      roleMenuGrant: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      tenantMenuGrant: {
        findMany: jest.fn().mockResolvedValue([{ systemMenuId: 1 }]),
        deleteMany: jest.fn(() => { state.menuIds = []; return { count: 3 }; }),
        createMany: jest.fn(({ data }) => {
          state.menuIds = data.map((item) => item.systemMenuId);
          return { count: data.length };
        }),
      },
      auditOutbox: { create: jest.fn() },
    };
    const prisma = {
      systemMenu: { findMany: jest.fn().mockResolvedValue(catalog) },
      tenant: { findFirst: jest.fn().mockResolvedValue({ id: 1 }) },
      tenantSubscription: {
        findFirst: jest.fn().mockResolvedValue({
          plan: { menuGrants: catalog.map((menu) => ({ systemMenuId: menu.id })) },
        }),
      },
      $transaction: jest.fn(async (callback) => {
        const snapshot = structuredClone(state);
        try { return await callback(tx); } catch (error) { Object.assign(state, snapshot); throw error; }
      }),
      runWithTenantBypass: jest.fn(),
    };
    prisma.runWithTenantBypass.mockImplementation((_metadata, callback) => callback(prisma));
    const outbox = { append: jest.fn().mockResolvedValue(undefined) };
    const factory = { create: jest.fn((input, metadata) => ({ ...input, ...metadata })) };
    return {
      service: new (SaasTenantsService as any)(prisma, {} as any, outbox, factory) as SaasTenantsService,
      prisma, tx, outbox, factory, state,
    };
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

  it('rejects ids outside the subscribed plan ceiling', async () => {
    const { service, prisma } = createService();
    prisma.tenantSubscription.findFirst.mockResolvedValueOnce({
      plan: { menuGrants: [{ systemMenuId: 1 }] },
    });
    await expect(service.updateMenuGrants(1, [2])).rejects.toBeInstanceOf(BadRequestException);
  });

  it('appends UPDATE_TENANT_MENU_GRANTS inside the bypass transaction', async () => {
    const { service, tx, outbox } = createService();
    await service.updateMenuGrants(1, [2]);
    expect(outbox.append).toHaveBeenCalledWith(tx, expect.objectContaining({
      semanticAction: 'UPDATE_TENANT_MENU_GRANTS',
      actorDomain: 'PLATFORM',
    }));
  });

  it('transactionally audits tenant status and owner changes', async () => {
    const { service, tx, outbox } = createService();
    await service.update(1, { isEnabled: false });
    expect(outbox.append).toHaveBeenLastCalledWith(tx, expect.objectContaining({
      semanticAction: 'UPDATE_TENANT_STATUS',
    }));

    await (service as any).changeOwner(1, 11);
    expect(outbox.append).toHaveBeenLastCalledWith(tx, expect.objectContaining({
      semanticAction: 'CHANGE_TENANT_OWNER',
    }));
  });

  it.each([
    ['status', async (service: SaasTenantsService) => service.update(1, { isEnabled: false })],
    ['owner', async (service: SaasTenantsService) => service.changeOwner(1, 11)],
    ['menu grants', async (service: SaasTenantsService) => service.updateMenuGrants(1, [2])],
  ])('rolls back %s when the critical outbox append fails', async (_label, mutate) => {
    const { service, outbox, state } = createService();
    const before = structuredClone(state);
    outbox.append.mockRejectedValueOnce(new Error('outbox unavailable'));

    await expect(mutate(service)).rejects.toThrow('outbox unavailable');
    expect(state).toEqual(before);
  });

  it('does not accept an owner from another tenant', async () => {
    const { service, tx, outbox } = createService();
    tx.user.findFirst.mockResolvedValueOnce(null);

    await expect(service.changeOwner(1, 99)).rejects.toThrow(
      '新的租户所有者必须是当前租户的启用管理员',
    );
    expect(tx.user.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 99, tenantId: 1 }),
    }));
    expect(outbox.append).not.toHaveBeenCalled();
  });
});

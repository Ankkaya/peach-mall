import { RolesService } from './roles.service';

describe('RolesService tenant feature ceiling', () => {
  it('rejects assigning system menus not granted to the tenant', async () => {
    const prisma = {
      role: { findFirst: jest.fn().mockResolvedValue({ id: 1, code: 'operator' }) },
      tenantMenuGrant: { count: jest.fn().mockResolvedValue(1) },
      roleMenuGrant: {
        findMany: jest.fn(),
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
      replaceRoleMenuGrants: jest.fn(),
      requireTenantId: jest.fn().mockReturnValue(1),
      runInTransaction: jest.fn((callback) => callback(prisma)),
    } as any;
    const service = new (RolesService as any)(prisma, {}, {}) as RolesService;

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

  it('updates role grants and appends UPDATE_ROLE_GRANTS in one tenant transaction', async () => {
    const tx = {
      role: { findFirst: jest.fn().mockResolvedValue({ id: 1, code: 'operator' }) },
      tenantMenuGrant: { count: jest.fn().mockResolvedValue(2) },
      roleMenuGrant: {
        findMany: jest.fn().mockResolvedValue([{ systemMenuId: 10 }]),
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
      auditOutbox: { create: jest.fn() },
    };
    const prisma = {
      requireTenantId: jest.fn().mockReturnValue(5),
      runInTransaction: jest.fn((callback) => callback(tx)),
      roleMenuGrant: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const outbox = { append: jest.fn().mockResolvedValue(undefined) };
    const factory = { create: jest.fn((input, metadata) => ({ ...input, ...metadata })) };
    const service = new (RolesService as any)(prisma, outbox, factory) as RolesService;

    await service.assignMenus(1, [10, 11]);

    expect(prisma.runInTransaction).toHaveBeenCalledTimes(1);
    expect(outbox.append).toHaveBeenCalledWith(tx, expect.objectContaining({
      semanticAction: 'UPDATE_ROLE_GRANTS',
      tenantId: 5,
    }));
  });

  it('rejects and lets the transaction roll back when role-grant outbox append fails', async () => {
    const state = { menuIds: [10] };
    const tx = {
      role: { findFirst: jest.fn().mockResolvedValue({ id: 1, code: 'operator' }) },
      tenantMenuGrant: { count: jest.fn().mockResolvedValue(1) },
      roleMenuGrant: {
        findMany: jest.fn().mockResolvedValue([{ systemMenuId: 10 }]),
        deleteMany: jest.fn(() => { state.menuIds = []; }),
        createMany: jest.fn(({ data }) => { state.menuIds = data.map((item) => item.systemMenuId); }),
      },
      auditOutbox: { create: jest.fn() },
    };
    const prisma = {
      requireTenantId: jest.fn().mockReturnValue(5),
      runInTransaction: jest.fn(async (callback) => {
        const snapshot = [...state.menuIds];
        try { return await callback(tx); } catch (error) { state.menuIds = snapshot; throw error; }
      }),
      roleMenuGrant: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const outbox = { append: jest.fn().mockRejectedValue(new Error('outbox unavailable')) };
    const factory = { create: jest.fn((input, metadata) => ({ ...input, ...metadata })) };
    const service = new (RolesService as any)(prisma, outbox, factory) as RolesService;

    await expect(service.assignMenus(1, [11])).rejects.toThrow('outbox unavailable');
    expect(state.menuIds).toEqual([10]);
  });

  it('cannot bypass UPDATE_ROLE_GRANTS audit through the generic role update method', async () => {
    const tx = {
      role: {
        findFirst: jest.fn().mockResolvedValue({ id: 1, code: 'operator', name: 'Operator' }),
        update: jest.fn().mockResolvedValue({ id: 1, code: 'operator', name: 'Operator' }),
      },
      tenantMenuGrant: { count: jest.fn().mockResolvedValue(1) },
      roleMenuGrant: {
        findMany: jest.fn().mockResolvedValue([{ systemMenuId: 10 }]),
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
      auditOutbox: { create: jest.fn() },
    };
    const prisma = {
      requireTenantId: jest.fn().mockReturnValue(5),
      runInTransaction: jest.fn((callback) => callback(tx)),
    };
    const outbox = { append: jest.fn().mockResolvedValue(undefined) };
    const factory = { create: jest.fn((input, metadata) => ({ ...input, ...metadata })) };
    const service = new (RolesService as any)(prisma, outbox, factory) as RolesService;

    await service.update(1, { menuIds: [11] });

    expect(outbox.append).toHaveBeenCalledWith(tx, expect.objectContaining({
      semanticAction: 'UPDATE_ROLE_GRANTS',
      tenantId: 5,
    }));
  });
});

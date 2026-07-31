import { BadRequestException } from '@nestjs/common';
import { TenantRelationPolicy } from './tenant-relation-policy';

describe('TenantRelationPolicy', () => {
  const counts = {
    role: jest.fn(),
    user: jest.fn(),
    menu: jest.fn(),
    dictionaryType: jest.fn(),
  };
  const policy = new TenantRelationPolicy({
    role: { count: counts.role },
    user: { count: counts.user },
    menu: { count: counts.menu },
    dictionaryType: { count: counts.dictionaryType },
  } as never);

  beforeEach(() => {
    jest.clearAllMocks();
    Object.values(counts).forEach((count) =>
      count.mockImplementation(({ where }) => where.id.in.length),
    );
  });

  it('deduplicates and validates User.roles set/connect/disconnect selectors', async () => {
    await policy.validate({
      model: 'User',
      operation: 'update',
      tenantId: 7,
      args: {
        data: {
          roles: {
            set: [{ id: 1 }, { id: 1 }],
            connect: { id: 2 },
            disconnect: [{ id: 3 }, { id: 2 }],
          },
        },
      },
    });

    expect(counts.role).toHaveBeenCalledTimes(1);
    expect(counts.role).toHaveBeenCalledWith({
      where: { id: { in: [1, 2, 3] }, tenantId: 7, deletedAt: null },
    });
  });

  it('allows empty set and boolean disconnect without querying related rows', async () => {
    await policy.validate({
      model: 'Menu',
      operation: 'update',
      tenantId: 7,
      args: { data: { parent: { disconnect: true }, roles: { set: [] } } },
    });

    expect(counts.menu).not.toHaveBeenCalled();
    expect(counts.role).not.toHaveBeenCalled();
  });

  it('validates Role.menus and Role.users independently', async () => {
    await policy.validate({
      model: 'Role',
      operation: 'update',
      tenantId: 7,
      args: {
        data: {
          menus: { connect: [{ id: 10 }, { id: 11 }] },
          users: { set: [{ id: 20 }] },
        },
      },
    });

    expect(counts.menu).toHaveBeenCalledWith({
      where: { id: { in: [10, 11] }, tenantId: 7, deletedAt: null },
    });
    expect(counts.user).toHaveBeenCalledWith({
      where: { id: { in: [20] }, tenantId: 7, deletedAt: null },
    });
  });

  it('validates Menu parent scalar/relation, children, and roles', async () => {
    await policy.validate({
      model: 'Menu',
      operation: 'update',
      tenantId: 7,
      args: {
        data: {
          parentId: { set: 10 },
          parent: { connect: { id: 10 } },
          children: { connect: [{ id: 11 }, { id: 12 }] },
          roles: { disconnect: { id: 20 } },
        },
      },
    });

    expect(counts.menu).toHaveBeenCalledWith({
      where: { id: { in: [10, 11, 12] }, tenantId: 7, deletedAt: null },
    });
    expect(counts.role).toHaveBeenCalledWith({
      where: { id: { in: [20] }, tenantId: 7, deletedAt: null },
    });
  });

  it('validates DictionaryItem typeId and type selectors without duplicate lookups', async () => {
    await policy.validate({
      model: 'DictionaryItem',
      operation: 'create',
      tenantId: 7,
      args: {
        data: {
          typeId: 30,
          type: { connect: { id: 30 } },
        },
      },
    });

    expect(counts.dictionaryType).toHaveBeenCalledTimes(1);
    expect(counts.dictionaryType).toHaveBeenCalledWith({
      where: { id: { in: [30] }, tenantId: 7, deletedAt: null },
    });
  });

  it('rejects missing or cross-tenant related IDs', async () => {
    counts.role.mockResolvedValueOnce(1);

    await expect(
      policy.validate({
        model: 'User',
        operation: 'update',
        tenantId: 7,
        args: { data: { roles: { set: [{ id: 1 }, { id: 2 }] } } },
      }),
    ).rejects.toThrow('关联数据不存在或不属于当前租户');
  });

  it.each([
    'create',
    'createMany',
    'update',
    'updateMany',
    'upsert',
    'delete',
    'deleteMany',
    'connectOrCreate',
  ])('rejects unsupported nested relation mutation %s', async (nestedOperation) => {
    await expect(
      policy.validate({
        model: 'User',
        operation: 'update',
        tenantId: 7,
        args: { data: { roles: { [nestedOperation]: { id: 1 } } } },
      }),
    ).rejects.toThrow(`不支持的租户嵌套关系操作: ${nestedOperation}`);
  });

  it('rejects unsupported envelopes and non-numeric selectors', async () => {
    await expect(
      policy.validate({
        model: 'Role',
        operation: 'update',
        tenantId: 7,
        args: { data: { menus: { replace: [{ id: 1 }] } } },
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      policy.validate({
        model: 'Role',
        operation: 'update',
        tenantId: 7,
        args: { data: { menus: { connect: { id: '1' } } } },
      }),
    ).rejects.toThrow('租户关系写入必须使用数字 id');
  });

  it('validates both create and update branches of a top-level upsert', async () => {
    await policy.validate({
      model: 'DictionaryItem',
      operation: 'upsert',
      tenantId: 7,
      args: {
        create: { typeId: 30 },
        update: { type: { connect: { id: 31 } } },
      },
    });

    expect(counts.dictionaryType).toHaveBeenCalledWith({
      where: { id: { in: [30, 31] }, tenantId: 7, deletedAt: null },
    });
  });

  it('validates user references carried by observability records', async () => {
    await policy.validate({
      model: 'ApiErrorLog',
      operation: 'create',
      tenantId: 7,
      args: { data: { userId: 20, processedByUserId: 21 } },
    });

    expect(counts.user).toHaveBeenCalledWith({
      where: { id: { in: [20, 21] }, tenantId: 7, deletedAt: null },
    });

    counts.user.mockResolvedValueOnce(0);
    await expect(
      policy.validate({
        model: 'AuditOutbox',
        operation: 'create',
        tenantId: 7,
        args: { data: { actorId: 99 } },
      }),
    ).rejects.toThrow('关联数据不存在或不属于当前租户');
  });
});
